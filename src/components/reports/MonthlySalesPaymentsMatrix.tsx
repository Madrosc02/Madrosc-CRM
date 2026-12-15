import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Receipt,
  Search,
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
import { formatINR } from '../../lib/currencyFormat';
import {
  computePartyMonthlyLedger,
  computeSalespersonMonthlyLedger,
  getAvailableFyStartYears,
  getCurrentIndianFyStartYear,
  type FyMonthBucket,
  type PartyMonthlyLedgerRow,
  type SalespersonMonthlyLedgerRow,
} from '../../lib/monthlyLedgerEngine';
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
      month: FyMonthBucket | null; // null = entire active FY/Quarter window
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
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<string>(globalStateFilter || 'all');
  const [execFilter, setExecFilter] = useState<string>(globalExecFilter || 'all');
  const [drilldown, setDrilldown] = useState<DrilldownTarget>(null);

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
          (c.state || '').toLowerCase().includes(q) ||
          (c.district || '').toLowerCase().includes(q) ||
          partyExec.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [customers, stateFilter, globalDistrictFilter, execFilter, searchQuery]);

  const { months, rows: partyRows } = useMemo(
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

  const salespersonRows = useMemo(
    () =>
      computeSalespersonMonthlyLedger({
        customers: scopedCustomers,
        partyRows,
        fyStartYear,
        monthlyTarget: userSettings?.monthlyRevenueTarget,
      }),
    [scopedCustomers, partyRows, fyStartYear, userSettings?.monthlyRevenueTarget],
  );

  const activeQuarterConfig =
    QUARTER_OPTIONS.find((q) => q.value === quarterFilter) || QUARTER_OPTIONS[0];
  const visibleMonthIndices = activeQuarterConfig.indices;
  const visibleMonths = useMemo(
    () => visibleMonthIndices.map((idx) => months[idx]).filter(Boolean),
    [visibleMonthIndices, months],
  );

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
    const efficiencyPct = pool > 0 ? Math.min(100, Math.round((collected / pool) * 1000) / 10) : 0;
    return { monthly, opening, billed, collected, closing, efficiencyPct };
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
        'State',
        'District',
        'Territory Type',
        'Assigned Executive',
        'Opening Balance (INR)',
        ...monthHeaders,
        'Total FY Billed (INR)',
        'Total FY Collected (INR)',
        'Collection Efficiency %',
        'Closing Net Outstanding (INR)',
      ];
      const csvRows = partyRows.map((r) => [
        escapeCsv(r.partnerName),
        escapeCsv(r.state),
        escapeCsv(r.district),
        escapeCsv(r.territoryType),
        escapeCsv(r.assignedExecutive),
        r.openingBalance,
        ...visibleMonthIndices.flatMap((idx) => [r.months[idx].billed, r.months[idx].collected]),
        r.totalFyBilled,
        r.totalFyCollected,
        `${r.collectionEfficiencyPct}%`,
        r.closingNetOutstanding,
      ]);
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
      escapeCsv(r.executiveName),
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

  // Compute Drilldown Details (Invoices & Payment Receipts for selected partner/executive + period)
  const drilldownDetails = useMemo(() => {
    if (!drilldown) return null;

    const targetCustomerIds = new Set<string>();
    if (drilldown.kind === 'party') {
      targetCustomerIds.add(drilldown.row.customerId);
    } else {
      for (const pRow of partyRows) {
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

    const custNameById = new Map(customers.map((c) => [c.id, c.firmName || c.name]));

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

    const totalBilled =
      drilldown.month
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
      drilldown.kind === 'party' ? drilldown.row.partnerName : drilldown.rep.executiveName;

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
    partyRows,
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
    displayMode === 'both' ? 'Billed / Paid' : displayMode === 'billed' ? 'Billed' : 'Paid';

  return (
    <section className="bg-white dark:bg-[#0e1525] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-4 w-full max-w-full min-w-0 overflow-x-hidden">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-800/60">
              <FileSpreadsheet className="w-4 h-4" />
            </span>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Monthly Sales &amp; Payment Ledger
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/50">
              Indian FY ({fyLabel}: Apr – Mar)
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Click any partner row or monthly cell to inspect exact invoices &amp; payment UTRs. Annual totals remain pinned on the right.
          </p>
        </div>

        {/* Tab Switcher + FY Selector */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex bg-slate-100 dark:bg-[#141e33] p-1 rounded-lg border border-slate-200/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setActiveTab('party')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                activeTab === 'party'
                  ? 'bg-white dark:bg-[#1b2845] text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              By Franchise Party
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('salesperson')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                activeTab === 'salesperson'
                  ? 'bg-white dark:bg-[#1b2845] text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              By Sales Person
            </button>
          </div>

          <select
            aria-label="Select Financial Year"
            value={fyStartYear}
            onChange={(e) => setFyStartYear(Number(e.target.value))}
            className="text-xs font-semibold bg-white dark:bg-[#141e33] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 px-3 py-2 rounded-lg cursor-pointer"
          >
            {availableFyYears.map((yr) => (
              <option key={yr} value={yr}>
                FY {yr}-{String(yr + 1).slice(-2)} (Apr {yr} – Mar {yr + 1})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Filter Bar + Display Toggle + Quarter Filter + Excel Export (No inline partner dropdown!) */}
      <div className="bg-slate-50/80 dark:bg-[#141e33]/70 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Partner, Executive, State..."
              className="w-full pl-9 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            {searchQuery && (
              <button
                type="button"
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
            className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg font-medium cursor-pointer max-w-[180px]"
          >
            <option value="all">All States &amp; UTs (36)</option>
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
            className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg font-medium cursor-pointer"
          >
            <option value="all">All Executives</option>
            {executiveOptions.map((exec) => (
              <option key={exec} value={exec}>
                {exec}
              </option>
            ))}
            <option value="Unassigned">Unassigned</option>
          </select>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleExportExcelCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel/CSV
            </button>
          </div>
        </div>

        {/* Display Toggle + Quarter Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/70 dark:border-slate-800 pt-2.5">
          {/* Display Mode Toggle */}
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Display:
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
              {(
                [
                  { value: 'both', label: 'Billed & Paid' },
                  { value: 'billed', label: 'Billed Only' },
                  { value: 'paid', label: 'Payments Only' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDisplayMode(opt.value)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                    displayMode === opt.value
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quarter Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quarter:
            </span>
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
              {QUARTER_OPTIONS.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  onClick={() => setQuarterFilter(q.value)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                    quarterFilter === q.value
                      ? 'bg-slate-900 text-white dark:bg-indigo-500'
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

      {/* TAB 1: BY FRANCHISE PARTY */}
      {activeTab === 'party' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden w-full max-w-full">
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto custom-scrollbar">
            <table
              className={`w-full text-[11px] border-collapse ${
                quarterFilter === 'full' ? 'min-w-[1850px]' : 'min-w-[1150px]'
              }`}
            >
              <thead className="bg-slate-100 dark:bg-[#141e33] border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300 sticky top-0 z-30">
                <tr>
                  <th className="sticky left-0 z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-3 text-left font-bold w-[240px] min-w-[240px] border-r-2 border-slate-300 dark:border-slate-700">
                    Partner Name
                  </th>
                  <th className="py-3 px-2.5 text-left font-semibold min-w-[110px] border-r border-slate-200 dark:border-slate-800">
                    State
                  </th>
                  <th className="py-3 px-2.5 text-center font-semibold min-w-[105px] border-r border-slate-200 dark:border-slate-800">
                    Territory
                  </th>
                  <th className="py-3 px-2.5 text-left font-semibold min-w-[100px] border-r border-slate-200 dark:border-slate-800">
                    Executive
                  </th>
                  <th className="py-3 px-2.5 text-right font-semibold min-w-[110px] border-r border-slate-200 dark:border-slate-800">
                    Opening Bal
                  </th>

                  {visibleMonths.map((m) => (
                    <th
                      key={m.key}
                      className="py-3 px-2.5 text-right font-semibold min-w-[100px] border-r border-slate-200/70 dark:border-slate-800/70"
                    >
                      <div>{m.label}</div>
                      <div className="text-[9px] font-normal text-slate-400">{monthHeaderSub}</div>
                    </th>
                  ))}

                  {/* Sticky Right Columns: FY Total Billed, Total Paid, Collection %, Closing Balance */}
                  <th className="sticky right-[318px] z-40 py-3 px-2.5 text-right font-bold w-[112px] min-w-[112px] bg-blue-50 dark:bg-[#13213e] border-l-2 border-r border-slate-300 dark:border-slate-700">
                    FY Total Billed
                  </th>
                  <th className="sticky right-[206px] z-40 py-3 px-2.5 text-right font-bold w-[112px] min-w-[112px] bg-emerald-50 dark:bg-[#0f2926] border-r border-slate-200 dark:border-slate-700">
                    Total Paid
                  </th>
                  <th className="sticky right-[118px] z-40 py-3 px-2 text-right font-bold w-[88px] min-w-[88px] bg-slate-100 dark:bg-[#141e33] border-r border-slate-200 dark:border-slate-700">
                    Coll. %
                  </th>
                  <th className="sticky right-0 z-40 py-3 px-2.5 text-right font-bold w-[118px] min-w-[118px] bg-rose-50 dark:bg-[#2a1521]">
                    Closing Bal
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {partyRows.length === 0 ? (
                  <tr>
                    <td colSpan={9 + visibleMonths.length} className="py-10 text-center text-xs text-slate-400">
                      No franchise partners match the active filters.
                    </td>
                  </tr>
                ) : (
                  partyRows.map((row) => (
                    <tr
                      key={row.customerId}
                      onClick={() => setDrilldown({ kind: 'party', row, month: null })}
                      className="group hover:bg-slate-50/95 dark:hover:bg-[#141e33]/85 transition-colors cursor-pointer"
                    >
                      {/* Sticky Left: Partner Name + Dedicated Statement Button */}
                      <td className="sticky left-0 z-20 bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] py-2 px-3 w-[240px] min-w-[240px] border-r-2 border-slate-300 dark:border-slate-700">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate block">
                              {row.partnerName}
                            </span>
                            <span className="text-[10px] text-slate-400 truncate block">
                              {row.district ? `${row.district}, ` : ''}{row.state}
                            </span>
                          </div>
                          {onOpenPartyStatement && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPartyStatement(row.customerId);
                              }}
                              title={`Open Branded Statement of Account for ${row.partnerName}`}
                              className="shrink-0 inline-flex items-center gap-1 rounded-md border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/80 dark:bg-indigo-950/50 px-1.5 py-1 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white transition-colors cursor-pointer"
                            >
                              <FileText className="w-3 h-3" />
                              Stmt
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-slate-600 dark:text-slate-300 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        {row.state}
                      </td>
                      <td className="py-2.5 px-2.5 text-center border-r border-slate-200 dark:border-slate-800">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            row.territoryType === 'Monopoly'
                              ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                              : 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                          }`}
                        >
                          {row.territoryType === 'Monopoly' && <Lock className="w-2.5 h-2.5" />}
                          {row.territoryType}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 text-slate-700 dark:text-slate-200 font-medium border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        {row.assignedExecutive}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        {formatINR(row.openingBalance)}
                      </td>

                      {visibleMonths.map((m) => {
                        const cell = row.months[m.index];
                        return (
                          <td
                            key={m.key}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDrilldown({ kind: 'party', row, month: m });
                            }}
                            title={`Inspect ${row.partnerName} invoices & receipts for ${m.label}`}
                            className="py-2 px-2.5 text-right font-mono tabular-nums border-r border-slate-100 dark:border-slate-800/70 whitespace-nowrap hover:bg-indigo-50/70 dark:hover:bg-indigo-950/35 transition-colors"
                          >
                            {displayMode !== 'paid' && (
                              <div className={cell.billed > 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-300 dark:text-slate-600'}>
                                {cell.billed > 0 ? formatINR(cell.billed) : '—'}
                              </div>
                            )}
                            {displayMode !== 'billed' && (
                              <div
                                className={`${
                                  displayMode === 'paid' ? 'font-semibold' : 'text-[10px] font-semibold'
                                } ${
                                  cell.collected > 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-300 dark:text-slate-600'
                                }`}
                              >
                                {cell.collected > 0 ? formatINR(cell.collected) : '—'}
                              </div>
                            )}
                          </td>
                        );
                      })}

                      {/* Sticky Right Totals */}
                      <td className="sticky right-[318px] z-20 py-2.5 px-2.5 text-right font-mono font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-[#101c34] group-hover:bg-blue-100/80 dark:group-hover:bg-[#17284a] w-[112px] min-w-[112px] border-l-2 border-r border-slate-300 dark:border-slate-700 tabular-nums whitespace-nowrap">
                        {formatINR(row.totalFyBilled)}
                      </td>
                      <td className="sticky right-[206px] z-20 py-2.5 px-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-[#0d2220] group-hover:bg-emerald-100/80 dark:group-hover:bg-[#122e2b] w-[112px] min-w-[112px] border-r border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                        {formatINR(row.totalFyCollected)}
                      </td>
                      <td className="sticky right-[118px] z-20 py-2.5 px-2 text-right bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] w-[88px] min-w-[88px] border-r border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            row.collectionEfficiencyPct >= 85
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : row.collectionEfficiencyPct >= 60
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                          }`}
                        >
                          {row.collectionEfficiencyPct.toFixed(1)}%
                        </span>
                      </td>
                      <td className="sticky right-0 z-20 py-2.5 px-2.5 text-right font-mono font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-[#23121c] group-hover:bg-rose-100/80 dark:group-hover:bg-[#2e1825] w-[118px] min-w-[118px] tabular-nums whitespace-nowrap">
                        {formatINR(row.closingNetOutstanding)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>

              <tfoot className="bg-slate-100 dark:bg-[#141e33] border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-white sticky bottom-0 z-30">
                <tr>
                  <td className="sticky left-0 z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-3 border-r-2 border-slate-300 dark:border-slate-700">
                    Grand Total ({partyRows.length} Partners)
                  </td>
                  <td colSpan={3} className="py-3 px-2.5 border-r border-slate-200 dark:border-slate-800 text-slate-500 font-medium">
                    Scoped {fyLabel}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                    {formatINR(partyGrandTotals.opening)}
                  </td>
                  {visibleMonths.map((m) => {
                    const cell = partyGrandTotals.monthly[m.index];
                    return (
                      <td
                        key={m.key}
                        className="py-2 px-2.5 text-right font-mono tabular-nums border-r border-slate-200 dark:border-slate-800 whitespace-nowrap"
                      >
                        {displayMode !== 'paid' && <div>{formatINR(cell.billed)}</div>}
                        {displayMode !== 'billed' && (
                          <div className={displayMode === 'paid' ? 'text-emerald-700 dark:text-emerald-400' : 'text-[10px] text-emerald-700 dark:text-emerald-400'}>
                            {formatINR(cell.collected)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="sticky right-[318px] z-40 py-3 px-2.5 text-right font-mono tabular-nums text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-[#13213e] border-l-2 border-r border-slate-300 dark:border-slate-700 whitespace-nowrap">
                    {formatINR(partyGrandTotals.billed)}
                  </td>
                  <td className="sticky right-[206px] z-40 py-3 px-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-[#0f2926] border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    {formatINR(partyGrandTotals.collected)}
                  </td>
                  <td className="sticky right-[118px] z-40 py-3 px-2 text-right tabular-nums bg-slate-100 dark:bg-[#141e33] border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    {partyGrandTotals.efficiencyPct.toFixed(1)}%
                  </td>
                  <td className="sticky right-0 z-40 py-3 px-2.5 text-right font-mono tabular-nums text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-[#2a1521] whitespace-nowrap">
                    {formatINR(partyGrandTotals.closing)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: BY SALES PERSON */}
      {activeTab === 'salesperson' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden w-full max-w-full">
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto custom-scrollbar">
            <table
              className={`w-full text-[11px] border-collapse ${
                quarterFilter === 'full' ? 'min-w-[1720px]' : 'min-w-[1000px]'
              }`}
            >
              <thead className="bg-slate-100 dark:bg-[#141e33] border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300 sticky top-0 z-30">
                <tr>
                  <th className="sticky left-0 z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-3.5 text-left font-bold w-[210px] min-w-[210px] border-r-2 border-slate-300 dark:border-slate-700">
                    Inside-Sales Executive
                  </th>
                  {visibleMonths.map((m) => (
                    <th
                      key={m.key}
                      className="py-3 px-2.5 text-right font-semibold min-w-[100px] border-r border-slate-200/70 dark:border-slate-800/70"
                    >
                      <div>{m.label}</div>
                      <div className="text-[9px] font-normal text-slate-400">{monthHeaderSub}</div>
                    </th>
                  ))}
                  <th className="sticky right-[428px] z-40 py-3 px-2.5 text-right font-bold w-[112px] min-w-[112px] bg-blue-50 dark:bg-[#13213e] border-l-2 border-r border-slate-300 dark:border-slate-700">
                    FY Total Billed
                  </th>
                  <th className="sticky right-[316px] z-40 py-3 px-2.5 text-right font-bold w-[112px] min-w-[112px] bg-emerald-50 dark:bg-[#0f2926] border-r border-slate-200 dark:border-slate-700">
                    Total Paid
                  </th>
                  <th className="sticky right-[228px] z-40 py-3 px-2 text-right font-bold w-[88px] min-w-[88px] bg-slate-100 dark:bg-[#141e33] border-r border-slate-200 dark:border-slate-700">
                    Coll. %
                  </th>
                  <th className="sticky right-[118px] z-40 py-3 px-2.5 text-right font-bold w-[110px] min-w-[110px] bg-slate-100 dark:bg-[#141e33] border-r border-slate-200 dark:border-slate-700">
                    Target Ach. %
                  </th>
                  <th className="sticky right-0 z-40 py-3 px-2.5 text-right font-bold w-[118px] min-w-[118px] bg-rose-50 dark:bg-[#2a1521]">
                    Closing Bal
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {salespersonRows.map((rep) => (
                  <tr
                    key={rep.executiveName}
                    onClick={() => setDrilldown({ kind: 'executive', rep, month: null })}
                    className="group hover:bg-slate-50/90 dark:hover:bg-[#141e33]/80 transition-colors cursor-pointer"
                  >
                    <td className="sticky left-0 z-20 bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] py-2.5 px-3.5 w-[210px] min-w-[210px] border-r-2 border-slate-300 dark:border-slate-700">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/50 flex items-center justify-center font-bold text-[10px] shrink-0">
                          <UserCheck className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {rep.executiveName}
                          </div>
                          <div className="text-[10px] text-slate-400 tabular-nums">
                            {rep.partnerCount} franchise partner{rep.partnerCount === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>
                    </td>

                    {visibleMonths.map((m) => {
                      const cell = rep.months[m.index];
                      return (
                        <td
                          key={m.key}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDrilldown({ kind: 'executive', rep, month: m });
                          }}
                          className="py-2 px-2.5 text-right font-mono tabular-nums border-r border-slate-100 dark:border-slate-800/70 whitespace-nowrap hover:bg-indigo-50/70 dark:hover:bg-indigo-950/35"
                        >
                          {displayMode !== 'paid' && (
                            <div className={cell.billed > 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-300 dark:text-slate-600'}>
                              {cell.billed > 0 ? formatINR(cell.billed) : '—'}
                            </div>
                          )}
                          {displayMode !== 'billed' && (
                            <div
                              className={`${
                                displayMode === 'paid' ? 'font-semibold' : 'text-[10px] font-semibold'
                              } ${
                                cell.collected > 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            >
                              {cell.collected > 0 ? formatINR(cell.collected) : '—'}
                            </div>
                          )}
                        </td>
                      );
                    })}

                    <td className="sticky right-[428px] z-20 py-2.5 px-2.5 text-right font-mono font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-[#101c34] group-hover:bg-blue-100/80 dark:group-hover:bg-[#17284a] w-[112px] min-w-[112px] border-l-2 border-r border-slate-300 dark:border-slate-700 tabular-nums whitespace-nowrap">
                      {formatINR(rep.totalFyBilled)}
                    </td>
                    <td className="sticky right-[316px] z-20 py-2.5 px-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-[#0d2220] group-hover:bg-emerald-100/80 dark:group-hover:bg-[#122e2b] w-[112px] min-w-[112px] border-r border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                      {formatINR(rep.totalFyCollected)}
                    </td>
                    <td className="sticky right-[228px] z-20 py-2.5 px-2 text-right bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] w-[88px] min-w-[88px] border-r border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold ${
                          rep.collectionRatioPct >= 85
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : rep.collectionRatioPct >= 60
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                        }`}
                      >
                        {rep.collectionRatioPct.toFixed(1)}%
                      </span>
                    </td>
                    <td className="sticky right-[118px] z-20 py-2.5 px-2.5 text-right bg-white dark:bg-[#0e1525] group-hover:bg-slate-50 dark:group-hover:bg-[#141e33] w-[110px] min-w-[110px] border-r border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                      <div className="flex flex-col items-end gap-1">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {rep.targetAchievementPct.toFixed(1)}%
                        </span>
                        <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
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
                    <td className="sticky right-0 z-20 py-2.5 px-2.5 text-right font-mono font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-[#23121c] group-hover:bg-rose-100/80 dark:group-hover:bg-[#2e1825] w-[118px] min-w-[118px] tabular-nums whitespace-nowrap">
                      {formatINR(rep.netOutstandingManaged)}
                    </td>
                  </tr>
                ))}
              </tbody>

              <tfoot className="bg-slate-100 dark:bg-[#141e33] border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-white sticky bottom-0 z-30">
                <tr>
                  <td className="sticky left-0 z-40 bg-slate-100 dark:bg-[#141e33] py-3 px-3.5 border-r-2 border-slate-300 dark:border-slate-700">
                    Desk Total ({salespersonRows.length} Executives)
                  </td>
                  {visibleMonths.map((m) => {
                    const cell = repGrandTotals.monthly[m.index];
                    return (
                      <td
                        key={m.key}
                        className="py-2 px-2.5 text-right font-mono tabular-nums border-r border-slate-200 dark:border-slate-800 whitespace-nowrap"
                      >
                        {displayMode !== 'paid' && <div>{formatINR(cell.billed)}</div>}
                        {displayMode !== 'billed' && (
                          <div className={displayMode === 'paid' ? 'text-emerald-700 dark:text-emerald-400' : 'text-[10px] text-emerald-700 dark:text-emerald-400'}>
                            {formatINR(cell.collected)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="sticky right-[428px] z-40 py-3 px-2.5 text-right font-mono tabular-nums text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-[#13213e] border-l-2 border-r border-slate-300 dark:border-slate-700 whitespace-nowrap">
                    {formatINR(repGrandTotals.billed)}
                  </td>
                  <td className="sticky right-[316px] z-40 py-3 px-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-[#0f2926] border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    {formatINR(repGrandTotals.collected)}
                  </td>
                  <td className="sticky right-[228px] z-40 py-3 px-2 text-right tabular-nums bg-slate-100 dark:bg-[#141e33] border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    {repGrandTotals.ratioPct.toFixed(1)}%
                  </td>
                  <td className="sticky right-[118px] z-40 py-3 px-2.5 text-right tabular-nums bg-slate-100 dark:bg-[#141e33] border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    {repGrandTotals.achPct.toFixed(1)}%
                  </td>
                  <td className="sticky right-0 z-40 py-3 px-2.5 text-right font-mono tabular-nums text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-[#2a1521] whitespace-nowrap">
                    {formatINR(repGrandTotals.closing)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Period / Partner Drill-Down Drawer (Exact Invoices & Payment Receipts) */}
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
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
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

            {/* Invoices & Billed Orders */}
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
                    <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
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

            {/* Payment Receipts */}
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
                    <thead className="bg-muted/60 text-[10px] uppercase text-muted-foreground border-b border-border">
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
