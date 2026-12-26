import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Landmark,
  Lock,
  MessageCircle,
  Package,
  Presentation,
  Printer,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  buildStateFilterOptions,
  indianStatesAndDistricts,
  resolveMasterStateName,
} from '../data/indianStatesAndDistricts';
import { getCurrentIndianFyStartYear } from '../lib/monthlyLedgerEngine';
import { extractOwnerTag } from '../lib/pacingAndRouting';
import {
  formatCleanLocation,
  formatOwnerShortName,
  formatPartnerDisplayName,
} from '../lib/partnerDisplay';
import { getAvailableExecutives } from '../lib/partnerMetadata';
import {
  buildAgingReportData,
  buildComplianceAuditData,
  buildGstr1ReportData,
  buildManagementBoardPackData,
  buildPartyStatementData,
  buildTerritoryMarginReportData,
  computeAccountingReconciliation,
  downloadExcelCsv,
  formatINR,
  formatLakhs,
  formatReportDate,
} from '../lib/pharmaReportsEngine';
import MonthlySalesPaymentsMatrix from './reports/MonthlySalesPaymentsMatrix';
import { ManagementBoardPackModal } from './reports/ManagementBoardPackModal';
import { ReportPreviewDrawer, type StudioReportId } from './reports/ReportPreviewDrawer';

type DatePreset = 'full-fy' | 'this-month' | 'last-30d' | 'last-90d' | 'all-time' | 'custom';
type ReportCategoryTab = 'all' | 'financial' | 'sales-territory' | 'gst-compliance';

const CATEGORY_TABS: { value: ReportCategoryTab; label: string }[] = [
  { value: 'all', label: 'All Reports' },
  { value: 'financial', label: 'Financial & Party Ledgers' },
  { value: 'sales-territory', label: 'Sales & Territory' },
  { value: 'gst-compliance', label: 'GST & Pharma Compliance' },
];

const toLocalIso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const ReportsPage: React.FC = () => {
  const { customers, sales, invoices, products, allPayments, userSettings } = useApp();
  const { user, enterpriseRole } = useAuth();
  const { addToast } = useToast();
  const isSuperAdmin =
    enterpriseRole === 'super_admin' ||
    String(user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com';

  const [stateFilter, setStateFilter] = useState<string>('all');
  const [districtFilter, setDistrictFilter] = useState<string>('all');
  const [execFilter, setExecFilter] = useState<string>('all');
  const [datePreset, setDatePreset] = useState<DatePreset>('full-fy');
  const [customStart, setCustomStart] = useState<string>(() => {
    const fy = getCurrentIndianFyStartYear();
    return `${fy}-04-01`;
  });
  const [customEnd, setCustomEnd] = useState<string>(() => toLocalIso(new Date()));

  const [activeCategory, setActiveCategory] = useState<ReportCategoryTab>('all');
  const [activePreviewReport, setActivePreviewReport] = useState<StudioReportId | null>(null);
  const [selectedPartyId, setSelectedPartyId] = useState<string>('');
  const [isBoardPackOpen, setIsBoardPackOpen] = useState(false);

  const availableStates = useMemo(() => buildStateFilterOptions(customers), [customers]);
  const availableDistricts = useMemo(
    () => (stateFilter === 'all' ? [] : indianStatesAndDistricts[stateFilter] || []),
    [stateFilter],
  );
  const executiveOptions = useMemo(() => getAvailableExecutives(customers), [customers]);

  const { startDate, endDate, dateRangeLabel } = useMemo(() => {
    const now = new Date();
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const fyStart = getCurrentIndianFyStartYear(now);

    if (datePreset === 'this-month') {
      const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return { startDate: s, endDate: todayEnd, dateRangeLabel: `This Month (${formatReportDate(toLocalIso(s))} – ${formatReportDate(toLocalIso(todayEnd))})` };
    }
    if (datePreset === 'last-30d') {
      const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
      return { startDate: s, endDate: todayEnd, dateRangeLabel: 'Last 30 Days' };
    }
    if (datePreset === 'last-90d') {
      const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 89, 0, 0, 0, 0);
      return { startDate: s, endDate: todayEnd, dateRangeLabel: 'Last 90 Days' };
    }
    if (datePreset === 'all-time') {
      const s = new Date(2020, 0, 1, 0, 0, 0, 0);
      return { startDate: s, endDate: todayEnd, dateRangeLabel: 'All Recorded History' };
    }
    if (datePreset === 'custom' && customStart && customEnd) {
      const s = new Date(`${customStart}T00:00:00`);
      const e = new Date(`${customEnd}T23:59:59`);
      if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
        const [fromD, toD] = s <= e ? [s, e] : [e, s];
        return {
          startDate: fromD,
          endDate: toD,
          dateRangeLabel: `${formatReportDate(toLocalIso(fromD))} – ${formatReportDate(toLocalIso(toD))}`,
        };
      }
    }
    const fyS = new Date(fyStart, 3, 1, 0, 0, 0, 0);
    const fyE = new Date(fyStart + 1, 2, 31, 23, 59, 59, 999);
    return {
      startDate: fyS,
      endDate: fyE,
      dateRangeLabel: `FY ${fyStart}-${String(fyStart + 1).slice(-2)} (Apr ${fyStart} – Mar ${fyStart + 1})`,
    };
  }, [datePreset, customStart, customEnd]);

  const handleStateChange = (next: string) => {
    setStateFilter(next);
    setDistrictFilter('all');
  };

  const scopedCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (stateFilter !== 'all' && resolveMasterStateName(c.state) !== stateFilter) return false;
      if (
        districtFilter !== 'all' &&
        (c.district || '').trim().toLowerCase() !== districtFilter.trim().toLowerCase()
      ) {
        return false;
      }
      const owner = extractOwnerTag(c.tags) || 'Unassigned';
      if (execFilter === 'unassigned' && owner !== 'Unassigned') return false;
      if (execFilter !== 'all' && execFilter !== 'unassigned' && owner !== execFilter) return false;
      return true;
    });
  }, [customers, stateFilter, districtFilter, execFilter]);

  const scopeSummary = useMemo(() => {
    const parts = [
      dateRangeLabel,
      stateFilter === 'all' ? 'All States (36)' : `${stateFilter}${districtFilter !== 'all' ? ` · ${districtFilter}` : ''}`,
      execFilter === 'all' ? 'All Executives' : execFilter === 'unassigned' ? 'Unassigned' : execFilter,
    ];
    return parts.join(' | ');
  }, [dateRangeLabel, stateFilter, districtFilter, execFilter]);

  const reconciliation = useMemo(
    () =>
      computeAccountingReconciliation({
        scopedCustomers,
        sales,
        invoices,
        payments: allPayments,
        startDate,
        endDate,
      }),
    [scopedCustomers, sales, invoices, allPayments, startDate, endDate],
  );

  // Live metrics for the 5 specialized report studio cards
  const effectivePartyId =
    selectedPartyId && scopedCustomers.some((c) => c.id === selectedPartyId)
      ? selectedPartyId
      : scopedCustomers[0]?.id || customers[0]?.id || '';

  const gstr1Preview = useMemo(
    () => buildGstr1ReportData({ scopedCustomers, invoices, products, startDate, endDate }),
    [scopedCustomers, invoices, products, startDate, endDate],
  );

  const agingPreview = useMemo(
    () => buildAgingReportData({ scopedCustomers, sales, invoices, payments: allPayments, cutoffEnd: endDate }),
    [scopedCustomers, sales, invoices, allPayments, endDate],
  );

  const compliancePreview = useMemo(
    () => buildComplianceAuditData({ scopedCustomers, invoices, startDate, endDate }),
    [scopedCustomers, invoices, startDate, endDate],
  );

  const territoryMarginPreview = useMemo(
    () => buildTerritoryMarginReportData({ scopedCustomers, sales, invoices, products, startDate, endDate }),
    [scopedCustomers, sales, invoices, products, startDate, endDate],
  );

  const boardPackData = useMemo(
    () =>
      buildManagementBoardPackData({
        scopedCustomers,
        sales,
        invoices,
        payments: allPayments,
        products,
        startDate,
        endDate,
        monthlyTarget: userSettings?.monthlyRevenueTarget || 5000000,
      }),
    [scopedCustomers, sales, invoices, allPayments, products, startDate, endDate, userSettings?.monthlyRevenueTarget],
  );

  interface StudioCardDef {
    id: StudioReportId;
    category: Exclude<ReportCategoryTab, 'all'>;
    title: string;
    description: string;
    badge: string;
    highlightMetric: string;
    icon: React.ComponentType<{ className?: string }>;
    toneClass: string;
  }

  const studioCards: StudioCardDef[] = [
    {
      id: 'party-statement',
      category: 'financial',
      title: 'Branded Party Statement of Account',
      description:
        'Official Madrosc Pharma ledger per franchise partner with GSTIN, DL 20B/21B #, Opening Balance, chronological Invoices & UTRs, and Closing Balance.',
      badge: `${scopedCustomers.length} partners`,
      highlightMetric: `Closing O/S ${formatLakhs(reconciliation.totalOutstanding)}`,
      icon: FileText,
      toneClass: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-300',
    },
    {
      id: 'aging',
      category: 'financial',
      title: 'Outstanding Receivables & 30/60/90-Day Aging',
      description:
        'Debtors sorted highest-overdue first with credit limit utilization % and 1-click WhatsApp payment reminder text.',
      badge: `${agingPreview.rows.length} debtors`,
      highlightMetric: `31d+ Overdue ${formatLakhs(agingPreview.bucketTotals.overdue31Plus)}`,
      icon: AlertCircle,
      toneClass: 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300',
    },
    {
      id: 'gstr1',
      category: 'gst-compliance',
      title: 'GSTR-1 B2B & Table 12 HSN Summary',
      description:
        'Invoices aggregated by partner GSTIN, State Place of Supply, HSN (3004, 2106), Taxable, CGST/SGST/IGST split & Table 13 Document Series.',
      badge: `${gstr1Preview.totals.invoiceCount} B2B invoices`,
      highlightMetric: `Tax ${formatINR(gstr1Preview.totals.totalTax)}`,
      icon: Landmark,
      toneClass: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-300',
    },
    {
      id: 'compliance',
      category: 'gst-compliance',
      title: 'Drug License (20B/21B) & e-Way Bill (>₹50k) Audit',
      description:
        'Flags expiring or missing Form 20B/21B drug licenses, GSTIN gaps, and consignments >₹50,000 with transport LR tracking.',
      badge: `${compliancePreview.summary.criticalDl + compliancePreview.summary.warningDl} DL alerts`,
      highlightMetric: `${compliancePreview.summary.ewayTotal} e-Way bills`,
      icon: ShieldAlert,
      toneClass: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300',
    },
    {
      id: 'territory-margin',
      category: 'sales-territory',
      title: isSuperAdmin
        ? 'Monopoly vs. Open Territory & Margin'
        : 'Monopoly vs. Open Territory Revenue',
      description: isSuperAdmin
        ? 'Canonical state-wise Monopoly vs. Open territory split paired with SKU-level net margin after schemes.'
        : 'Canonical state-wise Monopoly vs. Open territory revenue split and outstanding exposure.',
      badge: `${territoryMarginPreview.stateRows.filter((s) => s.state !== 'Unmapped Territory').length} mapped states`,
      highlightMetric: `${territoryMarginPreview.totals.monopolyPct}% Monopoly mix`,
      icon: Lock,
      toneClass: 'bg-purple-50 text-purple-600 dark:bg-purple-950/50 dark:text-purple-300',
    },
    {
      id: 'clients-master',
      category: 'sales-territory',
      title: 'Franchise Client Directory Master',
      description:
        'Complete franchise partner directory across all 36 States & UTs with tiers, owners, territory locks, and balances.',
      badge: `${scopedCustomers.length} clients`,
      highlightMetric: `${scopedCustomers.filter((c) => c.monopolyStatus === 'Monopoly').length} Monopoly`,
      icon: Users,
      toneClass: 'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-300',
    },
    {
      id: 'products-master',
      category: 'sales-territory',
      title: 'Pharma Product Catalog & Pricing Master',
      description:
        'Full SKU catalog with salt composition, packing, MRP, Rate, HSN codes, and GST percentages.',
      badge: `${products.length} SKUs`,
      highlightMetric: `${products.filter((p) => p.status !== 'Inactive').length} active`,
      icon: Package,
      toneClass: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-950/50 dark:text-cyan-300',
    },
  ];

  const visibleStudioCards = useMemo(
    () =>
      activeCategory === 'all'
        ? studioCards
        : studioCards.filter((c) => c.category === activeCategory),
    [activeCategory, studioCards],
  );

  const handleQuickDownloadCsv = (reportId: StudioReportId) => {
    if (reportId === 'party-statement') {
      const cust = scopedCustomers.find((c) => c.id === effectivePartyId) || customers[0];
      if (!cust) return;
      const st = buildPartyStatementData({ customer: cust, sales, invoices, payments: allPayments, startDate, endDate });
      downloadExcelCsv(
        `party_statement_${(st.firmName || 'party').replace(/[^a-z0-9]/gi, '_')}`,
        ['Date', 'Ref #', 'Type', 'Narration', 'Debit (INR)', 'Credit (INR)', 'Balance (INR)'],
        [
          ['Opening', '—', 'Opening', 'Brought Forward', 0, 0, st.openingBalance],
          ...st.lines.map((l) => [l.date, l.refNo, l.type, l.narration, l.debit, l.credit, l.runningBalance]),
        ],
      );
    } else if (reportId === 'gstr1') {
      downloadExcelCsv(
        'gstr1_b2b_hsn_summary',
        ['Partner', 'GSTIN', 'State', 'Supply', 'Invoices', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total'],
        gstr1Preview.b2bRows.map((r) => [r.partnerName, r.gstin, r.state, r.supplyType, r.invoiceCount, r.taxableValue, r.cgst, r.sgst, r.igst, r.invoiceTotal]),
      );
    } else if (reportId === 'aging') {
      downloadExcelCsv(
        'receivables_aging_30_60_90',
        ['Partner', 'State', 'Executive', 'Credit Limit', 'Outstanding', 'Util %', '0-30d', '31-60d', '61-90d', '90d+'],
        agingPreview.rows.map((r) => [r.partnerName, r.state, r.executive, r.creditLimit, r.outstanding, `${r.utilizationPct}%`, r.bucket0_30, r.bucket31_60, r.bucket61_90, r.bucket90Plus]),
      );
    } else if (reportId === 'compliance') {
      downloadExcelCsv(
        'dl_eway_compliance_audit',
        ['Partner', 'State', 'GSTIN', 'Form 20B', 'Form 21B', 'Severity', 'Findings'],
        compliancePreview.dlRows.map((d) => [d.partnerName, d.state, d.gstin, d.dl20bExpiry || 'Missing', d.dl21bExpiry || 'Missing', d.severity, d.issues.join('; ')]),
      );
    } else if (reportId === 'territory-margin') {
      downloadExcelCsv(
        'territory_monopoly_margin_leakage',
        ['State', 'Partners', 'Monopoly Rev', 'Open Rev', 'Total Rev', 'Mono %', 'Outstanding'],
        territoryMarginPreview.stateRows.map((s) => [s.state, s.partnerCount, s.monopolyRevenue, s.nonMonopolyRevenue, s.totalRevenue, `${s.monopolySharePct}%`, s.overdueReceivables]),
      );
    } else if (reportId === 'clients-master') {
      downloadExcelCsv(
        'clients_directory',
        ['Firm Name', 'Proprietor', 'Contact', 'State', 'District', 'Tier', 'Monopoly', 'Sales MTD', 'Outstanding'],
        scopedCustomers.map((c) => [c.firmName || c.name, c.personName, c.contact, c.state, c.district, c.tier, c.monopolyStatus, c.salesThisMonth || 0, c.outstandingBalance || 0]),
      );
    } else if (reportId === 'products-master') {
      downloadExcelCsv(
        'products_catalog',
        ['Brand Name', 'Composition', 'Segment', 'Packing', 'MRP', 'Rate', 'HSN', 'GST %', 'Status'],
        products.map((p) => [p.brandName, p.composition, p.segment || '', p.packing, p.mrp, p.purchaseRate, p.hsnCode || '', p.gstPercentage ?? '', p.status]),
      );
    }
    addToast('Excel/CSV exported', 'success');
  };

  return (
    <div className="p-4 sm:p-6 pb-20 max-w-[1600px] w-full min-w-0 mx-auto space-y-5 overflow-x-clip">
      {/* Top Executive Header + Board Pack CTA */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Enterprise Reports &amp; Statutory Studio
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Honest FY reconciliation, GSTR-1 HSN filings, DL 20B/21B audits, FIFO aging &amp; board-ready PDF/Excel exports.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsBoardPackOpen(true)}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-4 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer shrink-0"
        >
          <Presentation className="w-4 h-4" />
          Generate Management Board Pack
        </button>
      </div>

      {/* Global Filters: Date Range Picker + Executive + 36 States & UTs + Districts */}
      <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 shadow-xs flex flex-wrap items-center gap-2.5">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 mr-1">
          <Calendar className="w-4 h-4 text-indigo-500" />
          <span>Period:</span>
        </div>

        <select
          aria-label="Global Report Date Range Preset"
          value={datePreset}
          onChange={(e) => setDatePreset(e.target.value as DatePreset)}
          className="text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 px-3 py-2 rounded-lg cursor-pointer"
        >
          <option value="full-fy">Full FY (Apr – Mar)</option>
          <option value="this-month">This Month (MTD)</option>
          <option value="last-30d">Last 30 Days</option>
          <option value="last-90d">Last 90 Days</option>
          <option value="all-time">All Time</option>
          <option value="custom">Custom Date Range</option>
        </select>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="date"
              aria-label="Report start date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 rounded-lg"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              aria-label="Report end date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 rounded-lg"
            />
          </div>
        )}

        <select
          aria-label="Filter Reports by Executive"
          value={execFilter}
          onChange={(e) => setExecFilter(e.target.value)}
          className="text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 rounded-lg cursor-pointer"
        >
          <option value="all">All Executives</option>
          {executiveOptions.map((exec) => (
            <option key={exec} value={exec}>
              {formatOwnerShortName(exec)}
            </option>
          ))}
          <option value="unassigned">Unassigned Only</option>
        </select>

        <select
          aria-label="Filter Reports by State or Union Territory"
          value={stateFilter}
          onChange={(e) => handleStateChange(e.target.value)}
          className="text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 rounded-lg cursor-pointer max-w-[190px]"
        >
          <option value="all">All States &amp; UTs (36)</option>
          {availableStates.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter Reports by District"
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          disabled={stateFilter === 'all'}
          className="text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed max-w-[180px]"
        >
          <option value="all">
            {stateFilter === 'all' ? 'All Districts' : `All Districts (${availableDistricts.length})`}
          </option>
          {availableDistricts.map((dist) => (
            <option key={dist} value={dist}>
              {dist}
            </option>
          ))}
        </select>

        <span className="ml-auto text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {scopedCustomers.length} scoped partner{scopedCustomers.length === 1 ? '' : 's'} · {dateRangeLabel}
        </span>
      </div>

      {/* Honest 5-Card Executive KPI Strip (Neutral Hairlines + 2px Top Accents — Zero Fake Negative Opening!) */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative overflow-hidden bg-white dark:bg-[#0E1525] rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-slate-500" />
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Opening Balance
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums leading-tight">
              {formatLakhs(reconciliation.openingBalance)}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {formatINR(reconciliation.openingBalance)} b/f
            </p>
          </div>

          <div className="relative overflow-hidden bg-white dark:bg-[#0E1525] rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-[#1D4ED8] dark:bg-blue-500" />
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Recorded Sales
            </p>
            <p className="text-xl sm:text-2xl font-bold text-[#1E40AF] dark:text-blue-400 mt-1 tabular-nums leading-tight">
              {formatLakhs(reconciliation.totalRecordedSales)}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {reconciliation.salesOrderCount} orders ({reconciliation.invoiceCount} inv)
            </p>
          </div>

          <div className="relative overflow-hidden bg-white dark:bg-[#0E1525] rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              CRM Receipts
            </p>
            <p className="text-xl sm:text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums leading-tight">
              {Math.abs(reconciliation.totalRecordedPayments) >= 100000
                ? formatLakhs(reconciliation.totalRecordedPayments)
                : formatINR(reconciliation.totalRecordedPayments)}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {reconciliation.paymentCount} receipt(s) · {reconciliation.collectionRatioPct}%
            </p>
          </div>

          <div className="relative overflow-hidden bg-white dark:bg-[#0E1525] rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div
              className={`absolute inset-x-0 top-0 h-[2px] ${
                reconciliation.unloggedSettled > 100 ? 'bg-amber-500' : 'bg-slate-400'
              }`}
            />
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {reconciliation.unloggedSettled > 100 ? 'Unlogged Settled*' : 'Credit Notes'}
            </p>
            <p
              className={`text-xl sm:text-2xl font-bold mt-1 tabular-nums leading-tight ${
                reconciliation.unloggedSettled > 100
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {reconciliation.unloggedSettled > 100
                ? formatLakhs(reconciliation.unloggedSettled)
                : formatINR(reconciliation.creditNotes)}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {reconciliation.unloggedSettled > 100
                ? `${formatINR(reconciliation.unloggedSettled)} via Marg`
                : `${reconciliation.creditNoteCount} CNs`}
            </p>
          </div>

          <div className="relative overflow-hidden bg-white dark:bg-[#0E1525] rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 shadow-xs col-span-2 lg:col-span-1">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-[#BE123C] dark:bg-rose-500" />
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Live Outstanding
            </p>
            <p className="text-xl sm:text-2xl font-bold text-rose-700 dark:text-rose-400 mt-1 tabular-nums leading-tight">
              {formatLakhs(reconciliation.totalOutstanding)}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {agingPreview.rows.length} debtors · {formatLakhs(agingPreview.bucketTotals.overdue31Plus)} &gt;30d
            </p>
          </div>
        </div>

        {/* Honest Accounting Identity Strip */}
        <div
          className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            reconciliation.unloggedSettled > 100
              ? 'border-amber-200/80 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/25'
              : 'border-emerald-200/80 dark:border-emerald-800/50 bg-emerald-50/70 dark:bg-emerald-950/25'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-slate-700 dark:text-slate-200 tabular-nums">
            <span
              className={`font-sans font-bold uppercase tracking-wider text-[10px] ${
                reconciliation.unloggedSettled > 100
                  ? 'text-amber-800 dark:text-amber-300'
                  : 'text-emerald-800 dark:text-emerald-300'
              }`}
            >
              Ledger Check:
            </span>
            <span>Op ({formatINR(reconciliation.openingBalance)})</span>
            <span>+ Sales ({formatINR(reconciliation.totalRecordedSales)})</span>
            <span>− Receipts ({formatINR(reconciliation.totalRecordedPayments)})</span>
            {reconciliation.creditNotes > 0 && <span>− CN ({formatINR(reconciliation.creditNotes)})</span>}
            {reconciliation.unloggedSettled > 100 && (
              <span className="text-amber-800 dark:text-amber-300">
                − Settled* ({formatINR(reconciliation.unloggedSettled)})
              </span>
            )}
            <span className="font-bold text-slate-900 dark:text-white">
              = {formatINR(reconciliation.totalOutstanding)}
            </span>
          </div>
          {reconciliation.unloggedSettled > 100 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
              <AlertCircle className="w-3.5 h-3.5" />
              Pending Recon ({formatLakhs(reconciliation.unloggedSettled)} unlogged)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Reconciled (₹0 variance)
            </span>
          )}
        </div>
      </div>

      {/* Interactive Report Studio */}
      <section className="bg-white dark:bg-[#0e1525] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Interactive Pharma Report Studio
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Open Live Preview in a slide-over drawer before exporting Branded PDF, Excel/CSV, or WhatsApp Summary.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter report studio categories"
            className="flex flex-wrap gap-1.5 bg-slate-100 dark:bg-[#141e33] p-1 rounded-xl border border-slate-200/70 dark:border-slate-700"
          >
            {CATEGORY_TABS.map((tab) => {
              const isActive = activeCategory === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveCategory(tab.value)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-[#1b2845] text-indigo-700 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Balanced Grid: Featured Party Statement spans full row when viewing All Reports -> perfect 3x2 grid below! */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {visibleStudioCards.map((card) => {
            const isFeatured = activeCategory === 'all' && card.id === 'party-statement';
            return (
              <article
                key={card.id}
                className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 flex flex-col justify-between gap-3.5 hover:border-slate-300 dark:hover:border-slate-600 transition-colors shadow-xs ${
                  isFeatured ? 'md:col-span-2 xl:col-span-3 bg-slate-50/50 dark:bg-slate-900/40' : ''
                }`}
              >
                <div className={isFeatured ? 'flex flex-col lg:flex-row lg:items-center justify-between gap-4' : 'space-y-3'}>
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${card.toneClass}`}>
                      <card.icon className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                        {card.title}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full tabular-nums">
                          {card.badge}
                        </span>
                        <span className="text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/50 text-[#1D4ED8] dark:text-blue-300 px-2 py-0.5 rounded-full font-mono tabular-nums">
                          {card.highlightMetric}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {card.description}
                      </p>
                    </div>
                  </div>

                  {card.id === 'party-statement' && scopedCustomers.length > 0 && (
                    <div className={isFeatured ? 'lg:w-72 shrink-0' : ''}>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                        Quick Select Partner
                      </label>
                      <select
                        aria-label="Select partner for Branded Statement"
                        value={effectivePartyId}
                        onChange={(e) => setSelectedPartyId(e.target.value)}
                        className="w-full h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        {scopedCustomers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {formatPartnerDisplayName(c.firmName || c.name)} · {formatCleanLocation(c.city, c.district, c.state)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (card.id === 'party-statement' && effectivePartyId) {
                        setSelectedPartyId(effectivePartyId);
                      }
                      setActivePreviewReport(card.id);
                    }}
                    className={`${isFeatured ? 'px-5' : 'flex-1'} inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-3 text-xs font-semibold text-white transition-colors cursor-pointer`}
                  >
                    <TrendingUp className="w-3.5 h-3.5" />
                    Live Preview
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (card.id === 'party-statement' && effectivePartyId) {
                        setSelectedPartyId(effectivePartyId);
                      }
                      setActivePreviewReport(card.id);
                    }}
                    title="Preview & Export Branded PDF"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300" />
                    PDF
                  </button>

                  <button
                    type="button"
                    onClick={() => handleQuickDownloadCsv(card.id)}
                    title="Download Excel/CSV"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    CSV
                  </button>

                  <button
                    type="button"
                    onClick={() => setActivePreviewReport(card.id)}
                    title="Open WhatsApp Summary & Export"
                    className="inline-flex size-8 items-center justify-center rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Monthly Sales & Payment Ledger (Apr – Mar) */}
      <MonthlySalesPaymentsMatrix
        globalStateFilter={stateFilter}
        globalDistrictFilter={districtFilter}
        globalExecFilter={execFilter}
        onOpenPartyStatement={(customerId) => {
          setSelectedPartyId(customerId);
          setActivePreviewReport('party-statement');
        }}
      />

      {/* Slide-Over Report Preview Drawer */}
      <ReportPreviewDrawer
        reportId={activePreviewReport}
        onClose={() => setActivePreviewReport(null)}
        scopedCustomers={scopedCustomers}
        allCustomers={customers}
        sales={sales}
        invoices={invoices}
        payments={allPayments}
        products={products}
        startDate={startDate}
        endDate={endDate}
        scopeSummary={scopeSummary}
        selectedPartyId={effectivePartyId}
        onSelectPartyId={setSelectedPartyId}
      />

      {/* Management Board Pack Executive Modal */}
      <ManagementBoardPackModal
        open={isBoardPackOpen}
        onClose={() => setIsBoardPackOpen(false)}
        data={boardPackData}
        scopeSummary={scopeSummary}
        onPrintFallbackToast={() => addToast('Allow pop-ups to print or save Branded PDF.', 'info')}
      />
    </div>
  );
};

export default ReportsPage;
