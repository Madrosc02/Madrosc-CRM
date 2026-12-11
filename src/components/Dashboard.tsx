import React, { useMemo, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { indianStatesAndDistricts } from '../data/indianStatesAndDistricts';
import type { Customer, Invoice, Sale } from '../types';
import { AddClientDialog } from './crm-dashboard/add-client-dialog';
import { AttentionCard } from './crm-dashboard/attention-card';
import { DashboardSkeleton } from './crm-dashboard/dashboard-skeleton';
import { downloadPartnersCsv } from './crm-dashboard/export-csv';
import { formatINR, formatLakh } from './crm-dashboard/format';
import { FranchiseTable, type PartnerStatusFilter } from './crm-dashboard/franchise-table';
import { KpiGrid } from './crm-dashboard/kpi-grid';
import { OverlayDialog } from './crm-dashboard/overlay-dialog';
import { PageHeader } from './crm-dashboard/page-header';
import { StatusPill } from './crm-dashboard/panel';
import { PartnerDrawer } from './crm-dashboard/partner-drawer';
import { SalesTargetCard } from './crm-dashboard/sales-target-card';
import { SalesTrendCard } from './crm-dashboard/sales-trend-card';
import { TerritoryCard } from './crm-dashboard/territory-card';
import type {
  AttentionItem,
  DashboardFilters,
  FranchisePartner,
  KpiMetric,
  MtdComparison,
  NewClientInput,
  PartnerActionType,
  PartnerStatus,
  SalesTrendPoint,
  SalesTrendSeries,
  TerritoryPerformance,
  TrendRange,
} from './crm-dashboard/types';

const toLocalIsoDate = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const toDateTimeLocalInput = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}T10:00`;
};

const parseLocalDate = (dateStr: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(dateStr);
};

function extractOwnerFromTags(tags?: string[]): string | null {
  if (!tags || tags.length === 0) return null;
  const ownerTag = tags.find((t) => t.toLowerCase().startsWith('owner:'));
  if (!ownerTag) return null;
  const value = ownerTag.slice(6).trim();
  return value || null;
}

function classifyCustomerAccount(
  c: Customer,
  overdueAmount: number,
  owner: string | null,
): {
  status: PartnerStatus;
  actionType: PartnerActionType;
  actionLabel: string;
} {
  if (overdueAmount > 0) {
    return {
      status: 'overdue',
      actionType: 'open-overdue-invoices',
      actionLabel: 'Open overdue invoices',
    };
  }
  if (!owner && (c.outstandingBalance > 0 || c.daysSinceLastOrder >= 20)) {
    return {
      status: 'reactivation',
      actionType: 'assign-owner',
      actionLabel: 'Assign owner',
    };
  }
  if (c.salesThisMonth === 0 && c.daysSinceLastOrder >= 30) {
    return {
      status: 'reactivation',
      actionType: 'schedule-follow-up',
      actionLabel: 'Schedule follow-up',
    };
  }
  return {
    status: 'upsell',
    actionType: 'schedule-follow-up',
    actionLabel: 'Schedule follow-up',
  };
}

function buildMtdComparison(
  sales: Sale[],
  authoritativeCurrentMtd: number,
  now: Date,
): MtdComparison {
  const day = now.getDate();
  const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const currentMonthEnd = new Date(now.getFullYear(), now.getMonth(), day, 23, 59, 59, 999);

  const prevMonthFirst = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
  const prevMonthDays = new Date(prevMonthFirst.getFullYear(), prevMonthFirst.getMonth() + 1, 0).getDate();
  const clampedPrevDay = Math.min(day, prevMonthDays);
  const prevMonthSameDayEnd = new Date(
    prevMonthFirst.getFullYear(),
    prevMonthFirst.getMonth(),
    clampedPrevDay,
    23,
    59,
    59,
    999,
  );
  const prevMonthFullEnd = new Date(
    prevMonthFirst.getFullYear(),
    prevMonthFirst.getMonth(),
    prevMonthDays,
    23,
    59,
    59,
    999,
  );

  let currentLedger = 0;
  let prevSameDayLedger = 0;
  let hasAnyPrevMonthLedger = false;

  sales.forEach((s) => {
    const sd = parseLocalDate(s.date);
    if (Number.isNaN(sd.getTime())) return;
    const amt = Number(s.amount) || 0;
    if (sd >= currentMonthStart && sd <= currentMonthEnd) {
      currentLedger += amt;
    } else if (sd >= prevMonthFirst && sd <= prevMonthSameDayEnd) {
      prevSameDayLedger += amt;
      hasAnyPrevMonthLedger = true;
    } else if (sd >= prevMonthFirst && sd <= prevMonthFullEnd) {
      hasAnyPrevMonthLedger = true;
    }
  });

  const currentVal = authoritativeCurrentMtd > 0 ? authoritativeCurrentMtd : currentLedger;
  const deltaAmount = currentVal - prevSameDayLedger;
  const deltaPct = prevSameDayLedger > 0 ? Math.round((deltaAmount / prevSameDayLedger) * 100) : null;

  const curMonthName = now.toLocaleDateString('en-US', { month: 'short' });
  const prevMonthName = prevMonthFirst.toLocaleDateString('en-US', { month: 'short' });

  return {
    currentLabel: `${curMonthName} 1–${day} MTD`,
    currentValue: currentVal,
    previousLabel: `${prevMonthName} 1–${clampedPrevDay}`,
    previousValue: prevSameDayLedger,
    deltaAmount,
    deltaPct,
    hasPreviousLedger: hasAnyPrevMonthLedger,
  };
}

function buildTrendSeries(
  sales: Sale[],
  authoritativeCurrentMtd: number,
  range: TrendRange,
  customStart: string,
  customEnd: string,
): SalesTrendSeries {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  let start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

  if (range === 'custom' && customStart && customEnd) {
    const parsedStart = parseLocalDate(customStart);
    const parsedEnd = parseLocalDate(customEnd);
    if (!Number.isNaN(parsedStart.getTime()) && !Number.isNaN(parsedEnd.getTime())) {
      start = parsedStart <= parsedEnd ? parsedStart : parsedEnd;
      const chosenEnd = parsedStart <= parsedEnd ? parsedEnd : parsedStart;
      start.setHours(0, 0, 0, 0);
      end.setTime(chosenEnd.getTime());
      end.setHours(23, 59, 59, 999);
    }
  } else {
    switch (range) {
      case '7d':
        start.setDate(end.getDate() - 6);
        break;
      case '1m':
        start.setDate(end.getDate() - 29);
        break;
      case '3m':
        start.setMonth(end.getMonth() - 2, 1);
        break;
      case '1y':
        start.setFullYear(end.getFullYear() - 1);
        start.setDate(1);
        break;
      case '6m':
      default:
        start.setMonth(end.getMonth() - 5, 1);
        break;
    }
  }

  const diffDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  let mode: 'daily' | 'weekly' | 'monthly' = 'monthly';
  if (diffDays <= 14) mode = 'daily';
  else if (diffDays <= 45) mode = 'weekly';

  const buckets = new Map<string, { label: string; value: number; isPartial: boolean }>();

  if (mode === 'daily') {
    for (let i = 0; i < diffDays; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = toLocalIsoDate(d);
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      buckets.set(key, { label, value: 0, isPartial: i === diffDays - 1 });
    }
    sales.forEach((s) => {
      const sd = parseLocalDate(s.date);
      if (Number.isNaN(sd.getTime()) || sd < start || sd > end) return;
      const bucket = buckets.get(toLocalIsoDate(sd));
      if (bucket) bucket.value += Number(s.amount) || 0;
    });
  } else if (mode === 'weekly') {
    const weeks = Math.max(1, Math.ceil(diffDays / 7));
    for (let w = 0; w < weeks; w++) {
      const bucketKey = `W${w + 1}`;
      buckets.set(bucketKey, { label: `Week ${w + 1}`, value: 0, isPartial: w === weeks - 1 });
    }
    sales.forEach((s) => {
      const sd = parseLocalDate(s.date);
      if (Number.isNaN(sd.getTime()) || sd < start || sd > end) return;
      const dayIdx = Math.floor((sd.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
      const weekIdx = Math.min(weeks - 1, Math.max(0, Math.floor(dayIdx / 7)));
      const bucket = buckets.get(`W${weekIdx + 1}`);
      if (bucket) bucket.value += Number(s.amount) || 0;
    });
  } else {
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const endMonthKey = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}`;
    while (
      cursor.getFullYear() < end.getFullYear() ||
      (cursor.getFullYear() === end.getFullYear() && cursor.getMonth() <= end.getMonth())
    ) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      const label = cursor.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      buckets.set(key, { label, value: 0, isPartial: key === endMonthKey });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    sales.forEach((s) => {
      const sd = parseLocalDate(s.date);
      if (Number.isNaN(sd.getTime()) || sd < start || sd > end) return;
      const key = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.value += Number(s.amount) || 0;
    });
    // Ensure current-month bar reconciles with authoritative MTD when ledger lacks current MTD entries
    const curBucket = buckets.get(endMonthKey);
    if (curBucket && authoritativeCurrentMtd > 0 && curBucket.value === 0) {
      curBucket.value = authoritativeCurrentMtd;
    }
  }

  const points: SalesTrendPoint[] = Array.from(buckets.values());
  const totalInRange = points.reduce((sum, p) => sum + p.value, 0);
  const subtitleMap: Record<TrendRange, string> = {
    '7d': 'Daily sales over the past 7 days',
    '1m': 'Weekly sales over the past 30 days',
    '3m': 'Monthly sales over the past 3 months',
    '6m': 'Monthly sales over the past 6 months',
    '1y': 'Monthly sales over the past 12 months',
    custom: 'Sales across selected date range',
  };

  return {
    subtitle: subtitleMap[range],
    startDate: toLocalIsoDate(start),
    endDate: toLocalIsoDate(end),
    points,
    mtdComparison: buildMtdComparison(sales, authoritativeCurrentMtd, now),
    footnote: `Total recorded sales in window: ${formatLakh(totalInRange)}`,
    partialNote: points.some((p) => p.isPartial) ? 'Current month is partial MTD (see above for same-day comparison).' : undefined,
  };
}

const Dashboard: React.FC = () => {
  const {
    customers,
    sales,
    invoices,
    tasks,
    remarks,
    userSettings,
    loading,
    lastSyncedAt,
    crmError,
    retryLoadData,
    isDemoMode,
    enterDemoMode,
    searchQuery,
    setSearchQuery,
    addCustomer,
    updateCustomerTags,
    addRemark,
    openDetailModal,
    openAddTaskModal,
  } = useApp();
  const { user, userRole, authError, session, signOut } = useAuth();
  const { addToast } = useToast();

  const [filters, setFilters] = useState<DashboardFilters>({
    period: 'this-month',
    territory: 'all',
    division: 'all',
  });
  const [statusFilter, setStatusFilter] = useState<PartnerStatusFilter>('all');
  const [trendRange, setTrendRange] = useState<TrendRange>('6m');
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 2);
    return toLocalIsoDate(d);
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => toLocalIsoDate(new Date()));
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [selectedTerritoryState, setSelectedTerritoryState] = useState<string | null>(null);
  const [drilldownKpi, setDrilldownKpi] = useState<KpiMetric['id'] | null>(null);
  const [isAddClientOpen, setIsAddClientOpen] = useState(false);

  const now = new Date();
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const periodMonthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const shortMonthName = now.toLocaleDateString('en-US', { month: 'short' });

  const territoryOptions = useMemo(() => {
    const states = Array.from(new Set(customers.map((c) => c.state).filter(Boolean))).sort();
    return [{ value: 'all', label: 'All territories' }, ...states.map((s) => ({ value: s, label: s }))];
  }, [customers]);

  const allIndianStates = useMemo(
    () =>
      Object.keys(indianStatesAndDistricts)
        .sort()
        .map((s) => ({ value: s, label: s })),
    [],
  );

  const divisionOptions = useMemo(
    () => [
      { value: 'all', label: 'All divisions' },
      { value: 'Monopoly', label: 'Monopoly' },
      { value: 'Non-Monopoly', label: 'Non-Monopoly' },
    ],
    [],
  );

  const scopedCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (filters.territory !== 'all' && c.state !== filters.territory) return false;
      if (filters.division !== 'all' && c.monopolyStatus !== filters.division) return false;
      return true;
    });
  }, [customers, filters.territory, filters.division]);

  const scopedCustomerIds = useMemo(() => new Set(scopedCustomers.map((c) => c.id)), [scopedCustomers]);

  const scopedSales = useMemo(
    () => sales.filter((s) => scopedCustomerIds.has(s.customerId)),
    [sales, scopedCustomerIds],
  );

  // Compute sales strictly within selected period (using sales ledger)
  const periodLedgerStats = useMemo(() => {
    let cutoff: Date | null = null;
    if (filters.period === 'this-month') {
      cutoff = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    } else if (filters.period === 'last-30d') {
      cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30, 0, 0, 0, 0);
    } else if (filters.period === 'last-90d') {
      cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90, 0, 0, 0, 0);
    }

    const matchingSales = scopedSales.filter((s) => {
      if (!cutoff) return true;
      const sd = parseLocalDate(s.date);
      return !Number.isNaN(sd.getTime()) && sd >= cutoff;
    });

    const sum = matchingSales.reduce((acc, s) => acc + (Number(s.amount) || 0), 0);
    return { matchingSales, sum };
  }, [scopedSales, filters.period]);

  const customerMtdTotal = useMemo(
    () => scopedCustomers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0),
    [scopedCustomers],
  );

  // Reconciled authoritative sales headline:
  // - For 'this-month' (MTD), use customer monthly billed sum when populated (so KPI #1, Target %, Sales vs Target, and Territory sums reconcile to the exact rupee), else MTD sales ledger.
  // - For 'last-30d', 'last-90d', 'all', use the sales ledger filtered to that exact window.
  const authoritativeSales = useMemo(() => {
    if (filters.period === 'this-month') {
      return customerMtdTotal > 0 ? customerMtdTotal : periodLedgerStats.sum;
    }
    return periodLedgerStats.sum;
  }, [filters.period, customerMtdTotal, periodLedgerStats.sum]);

  const monthlyTarget = userSettings?.monthlyRevenueTarget || 5000000;
  // Scale target to selected territory scope if filtered by state/division
  const fullPortfolioBaseline = useMemo(
    () => customers.reduce((sum, c) => sum + (Number(c.avg6MoSales) || 0), 0),
    [customers],
  );
  const scopedBaseline = useMemo(
    () => scopedCustomers.reduce((sum, c) => sum + (Number(c.avg6MoSales) || 0), 0),
    [scopedCustomers],
  );
  const scopedMonthlyTarget = useMemo(() => {
    if (filters.territory === 'all' && filters.division === 'all') return monthlyTarget;
    if (fullPortfolioBaseline > 0) {
      return Math.round(monthlyTarget * (scopedBaseline / fullPortfolioBaseline));
    }
    return customers.length > 0 ? Math.round(monthlyTarget * (scopedCustomers.length / customers.length)) : monthlyTarget;
  }, [filters.territory, filters.division, monthlyTarget, fullPortfolioBaseline, scopedBaseline, customers.length, scopedCustomers.length]);

  const scopeLabel =
    filters.territory === 'all' && filters.division === 'all'
      ? 'All territories'
      : [filters.territory !== 'all' ? filters.territory : null, filters.division !== 'all' ? filters.division : null]
          .filter(Boolean)
          .join(' · ');

  const periodBadgeLabel =
    filters.period === 'this-month'
      ? `${shortMonthName} 1–${dayOfMonth} MTD`
      : filters.period === 'last-30d'
        ? 'Last 30 days'
        : filters.period === 'last-90d'
          ? 'Last 90 days'
          : 'All recorded';

  // Target pacing calculations
  const targetToDate = useMemo(
    () => (scopedMonthlyTarget * dayOfMonth) / Math.max(daysInMonth, 1),
    [scopedMonthlyTarget, dayOfMonth, daysInMonth],
  );
  const remainingDaysInMonth = Math.max(1, daysInMonth - dayOfMonth + 1);
  const currentMtdBilled = customerMtdTotal > 0 ? customerMtdTotal : periodLedgerStats.sum;
  const requiredDailyRunRate = Math.max(0, scopedMonthlyTarget - currentMtdBilled) / remainingDaysInMonth;

  // Build partner-level overdue, oldest overdue invoice, owner, and task due date
  const allPartners: FranchisePartner[] = useMemo(() => {
    const todayMs = now.getTime();
    const invoicesByCustomer = new Map<string, Invoice[]>();
    invoices.forEach((inv) => {
      const list = invoicesByCustomer.get(inv.customerId) || [];
      list.push(inv);
      invoicesByCustomer.set(inv.customerId, list);
    });

    const nextTaskByCustomer = new Map<string, string>();
    tasks
      .filter((t) => !t.completed)
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
      .forEach((t) => {
        if (!nextTaskByCustomer.has(t.customerId)) {
          nextTaskByCustomer.set(t.customerId, t.dueDate);
        }
      });

    return scopedCustomers
      .map((c) => {
        const owner = extractOwnerFromTags(c.tags);
        const outstanding = Number(c.outstandingBalance) || 0;
        const custInvoices = (invoicesByCustomer.get(c.id) || [])
          .slice()
          .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

        // Overdue = invoices aged >= 30 days (capped at current outstanding balance) or outstanding if account has no order in >=30 days
        let agedInvoiceSum = 0;
        let oldestOverdueInvoiceNo: string | undefined;
        let oldestOverdueDays: number | undefined;

        if (outstanding > 0) {
          for (const inv of custInvoices) {
            const invDate = parseLocalDate(inv.date);
            if (Number.isNaN(invDate.getTime())) continue;
            const ageDays = Math.floor((todayMs - invDate.getTime()) / (1000 * 60 * 60 * 24));
            if (ageDays >= 30) {
              agedInvoiceSum += Number(inv.totalAmount) || 0;
              if (!oldestOverdueInvoiceNo) {
                oldestOverdueInvoiceNo = inv.invoiceNo;
                oldestOverdueDays = ageDays;
              }
            }
          }
        }

        const overdueAmount =
          outstanding <= 0
            ? 0
            : agedInvoiceSum > 0
              ? Math.min(outstanding, agedInvoiceSum)
              : c.daysSinceLastOrder >= 30 || c.flag === 'Red'
                ? outstanding
                : 0;

        const cls = classifyCustomerAccount(c, overdueAmount, owner);

        return {
          id: c.id,
          name: c.firmName || c.name,
          contactName: c.personName || c.name,
          tier: c.tier || null,
          territory: c.state || 'Unknown',
          district: c.district,
          division: c.monopolyStatus || 'Non-Monopoly',
          billedThisMonth: Number(c.salesThisMonth) || 0,
          avg6MoSales: Number(c.avg6MoSales) || 0,
          daysSinceLastOrder: c.daysSinceLastOrder || 0,
          overdueAmount,
          oldestOverdueInvoiceNo,
          oldestOverdueDays,
          outstanding,
          status: cls.status,
          owner,
          nextDueDate: nextTaskByCustomer.get(c.id) || null,
          hasCreditHold:
            c.flag === 'Red' ||
            (c.tags || []).some((t) => t.toLowerCase().includes('credit hold')),
          phone: c.contact,
          email: c.email,
          nextAction: {
            type: cls.actionType,
            label: cls.actionLabel,
          },
        };
      })
      .sort((a, b) => b.overdueAmount - a.overdueAmount || b.outstanding - a.outstanding);
  }, [scopedCustomers, invoices, tasks]);

  const totalOverdueAmount = useMemo(
    () => allPartners.reduce((sum, p) => sum + p.overdueAmount, 0),
    [allPartners],
  );
  const totalOutstandingAmount = useMemo(
    () => allPartners.reduce((sum, p) => sum + p.outstanding, 0),
    [allPartners],
  );

  const kpis: KpiMetric[] = useMemo(() => {
    const receivablesCount = allPartners.filter((p) => p.outstanding > 0).length;
    const overdueCount = allPartners.filter((p) => p.overdueAmount > 0).length;
    const activeCount = scopedCustomers.filter((c) => (c.salesThisMonth || 0) > 0).length;
    const targetPct = scopedMonthlyTarget > 0 ? (authoritativeSales / scopedMonthlyTarget) * 100 : 0;

    const ledgerNote =
      filters.period === 'this-month' &&
      customerMtdTotal > 0 &&
      Math.abs(periodLedgerStats.sum - customerMtdTotal) > 1
        ? `Customer MTD billing · Txn ledger: ${formatLakh(periodLedgerStats.sum)}`
        : `${scopedSales.length} recorded sales in ledger`;

    return [
      {
        id: 'billed-sales',
        label: 'Billed sales',
        value: authoritativeSales,
        format: 'inr-lakh',
        periodScope: `${periodBadgeLabel} · ${scopeLabel}`,
        caption: ledgerNote,
        icon: 'sales',
      },
      {
        id: 'target-attainment',
        label: 'Target attainment',
        value: targetPct,
        format: 'percent',
        periodScope: `${shortMonthName} target · ${scopeLabel}`,
        caption: `${formatLakh(authoritativeSales)} of ${formatLakh(scopedMonthlyTarget)} target`,
        icon: 'target',
      },
      {
        id: 'total-receivables',
        label: 'Total receivables',
        value: totalOutstandingAmount,
        format: 'inr-lakh',
        periodScope: `As of today · ${scopeLabel}`,
        caption: `${formatLakh(totalOverdueAmount)} overdue now (${overdueCount}/${receivablesCount} accts)`,
        icon: 'receivables',
      },
      {
        id: 'active-partners',
        label: 'Active partners',
        value: activeCount,
        total: scopedCustomers.length,
        format: 'fraction',
        periodScope: `${shortMonthName} MTD · ${scopeLabel}`,
        caption: `${scopedCustomers.length - activeCount} partners with ₹0 billed this month`,
        icon: 'partners',
      },
    ];
  }, [
    allPartners,
    scopedCustomers,
    scopedMonthlyTarget,
    authoritativeSales,
    filters.period,
    customerMtdTotal,
    periodLedgerStats.sum,
    scopedSales.length,
    periodBadgeLabel,
    scopeLabel,
    shortMonthName,
    totalOutstandingAmount,
    totalOverdueAmount,
  ]);

  const visiblePartners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPartners.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return [p.name, p.contactName, p.territory, p.district || '', p.owner || 'Unassigned'].some((f) =>
        f.toLowerCase().includes(q),
      );
    });
  }, [allPartners, statusFilter, searchQuery]);

  // Priority 5: Pharma PCD commercial exceptions & accountable blockers
  const attentionItems: AttentionItem[] = useMemo(() => {
    const items: AttentionItem[] = [];
    const seenCustomers = new Set<string>();

    // 1. Credit hold blocking dispatch
    const creditHoldPartner = allPartners.find((p) => p.hasCreditHold && p.outstanding > 0);
    if (creditHoldPartner) {
      seenCustomers.add(creditHoldPartner.id);
      items.push({
        id: `pcd-hold-${creditHoldPartner.id}`,
        partnerId: creditHoldPartner.id,
        category: 'Credit hold',
        title: `Credit hold: ${creditHoldPartner.name}`,
        detail: `${formatLakh(creditHoldPartner.overdueAmount || creditHoldPartner.outstanding)} overdue · Dispatch blocked`,
        owner: creditHoldPartner.owner,
        dueDate: creditHoldPartner.nextDueDate,
        actionType: 'open-overdue-invoices',
        actionLabel: 'Open overdue invoices',
        tone: 'critical',
        badgeLabel: 'Credit hold',
      });
    }

    // 2. Required distributor document / DL / GST nearing expiry (from tasks/tags/remarks)
    const docTask = tasks.find(
      (t) =>
        !t.completed &&
        scopedCustomerIds.has(t.customerId) &&
        /(dl|drug license|gst|document|expiry|kyc)/i.test(t.task),
    );
    const docCustomer = docTask
      ? allPartners.find((p) => p.id === docTask.customerId)
      : allPartners.find((p) =>
          (customers.find((c) => c.id === p.id)?.tags || []).some((tag) => /(dl|gst|expiry|doc)/i.test(tag)),
        );
    if (docCustomer && !seenCustomers.has(docCustomer.id)) {
      seenCustomers.add(docCustomer.id);
      items.push({
        id: `pcd-doc-${docCustomer.id}`,
        partnerId: docCustomer.id,
        category: 'Doc expiry',
        title: `DL / Doc renewal: ${docCustomer.name}`,
        detail: docTask ? docTask.task : 'Distributor Drug License / GST verification nearing expiry',
        owner: docCustomer.owner,
        dueDate: docTask?.dueDate || docCustomer.nextDueDate,
        actionType: 'schedule-follow-up',
        actionLabel: 'Schedule follow-up',
        tone: 'warning',
        badgeLabel: 'Doc expiry',
      });
    }

    // 3. Franchise / Monopoly renewal due soon
    const renewalTask = tasks.find(
      (t) =>
        !t.completed &&
        scopedCustomerIds.has(t.customerId) &&
        /(renewal|agreement|monopoly)/i.test(t.task),
    );
    const renewalPartner = renewalTask
      ? allPartners.find((p) => p.id === renewalTask.customerId)
      : allPartners.find((p) => p.division === 'Monopoly' && p.daysSinceLastOrder >= 30);
    if (renewalPartner && !seenCustomers.has(renewalPartner.id)) {
      seenCustomers.add(renewalPartner.id);
      items.push({
        id: `pcd-renewal-${renewalPartner.id}`,
        partnerId: renewalPartner.id,
        category: 'Renewal due',
        title: `Franchise renewal: ${renewalPartner.name}`,
        detail: renewalTask
          ? renewalTask.task
          : `${renewalPartner.territory} monopoly review (${renewalPartner.daysSinceLastOrder}d quiet)`,
        owner: renewalPartner.owner,
        dueDate: renewalTask?.dueDate || renewalPartner.nextDueDate,
        actionType: renewalPartner.owner ? 'schedule-follow-up' : 'assign-owner',
        actionLabel: renewalPartner.owner ? 'Schedule follow-up' : 'Assign owner',
        tone: 'warning',
        badgeLabel: 'Renewal due',
      });
    }

    // 4. Highest collectible overdue invoice or unassigned overdue account
    const nextOverdue = allPartners.find((p) => p.overdueAmount > 0 && !seenCustomers.has(p.id));
    if (nextOverdue) {
      seenCustomers.add(nextOverdue.id);
      items.push({
        id: `pcd-overdue-${nextOverdue.id}`,
        partnerId: nextOverdue.id,
        category: 'Overdue',
        title: `Overdue: ${nextOverdue.name}`,
        detail: nextOverdue.oldestOverdueInvoiceNo
          ? `${formatLakh(nextOverdue.overdueAmount)} collectible · ${nextOverdue.oldestOverdueInvoiceNo} (${nextOverdue.oldestOverdueDays}d)`
          : `${formatLakh(nextOverdue.overdueAmount)} overdue receivable`,
        owner: nextOverdue.owner,
        dueDate: nextOverdue.nextDueDate,
        actionType: nextOverdue.owner ? 'open-overdue-invoices' : 'assign-owner',
        actionLabel: nextOverdue.owner ? 'Open overdue invoices' : 'Assign owner',
        tone: 'critical',
        badgeLabel: 'Overdue',
      });
    }

    // 5. Fallback: any unassigned partner needing follow-up
    if (items.length < 4) {
      const unassigned = allPartners.find((p) => !p.owner && !seenCustomers.has(p.id) && (p.outstanding > 0 || p.daysSinceLastOrder >= 30));
      if (unassigned) {
        items.push({
          id: `pcd-unassigned-${unassigned.id}`,
          partnerId: unassigned.id,
          category: 'Unassigned',
          title: `Unassigned account: ${unassigned.name}`,
          detail: `${unassigned.territory} · ${unassigned.daysSinceLastOrder}d since last order`,
          owner: null,
          dueDate: unassigned.nextDueDate,
          actionType: 'assign-owner',
          actionLabel: 'Assign owner',
          tone: 'info',
          badgeLabel: 'Unassigned',
        });
      }
    }

    return items.slice(0, 4);
  }, [allPartners, tasks, customers, scopedCustomerIds]);

  // Priority 4: Ranked Territory Performance explaining gap to target
  const territories: TerritoryPerformance[] = useMemo(() => {
    const byState = new Map<
      string,
      { billed: number; baseline: number; overdue: number; count: number }
    >();

    allPartners.forEach((p) => {
      const entry = byState.get(p.territory) || { billed: 0, baseline: 0, overdue: 0, count: 0 };
      entry.billed += p.billedThisMonth;
      entry.baseline += p.avg6MoSales;
      entry.overdue += p.overdueAmount;
      entry.count += 1;
      byState.set(p.territory, entry);
    });

    const totalStateBaseline = Array.from(byState.values()).reduce((s, e) => s + e.baseline, 0);
    const totalStateCount = allPartners.length;

    return Array.from(byState.entries()).map(([state, e]) => {
      const share =
        totalStateBaseline > 0
          ? e.baseline / totalStateBaseline
          : totalStateCount > 0
            ? e.count / totalStateCount
            : 0;
      const stateTarget = Math.round(scopedMonthlyTarget * share);
      const targetPct = stateTarget > 0 ? (e.billed / stateTarget) * 100 : null;
      const gap = e.billed - stateTarget;

      return {
        state,
        billed: e.billed,
        target: stateTarget,
        targetPct,
        gap,
        overdueReceivables: e.overdue,
        accountCount: e.count,
      };
    });
  }, [allPartners, scopedMonthlyTarget]);

  const activeTrendSeries = useMemo(
    () => buildTrendSeries(scopedSales, currentMtdBilled, trendRange, customStartDate, customEndDate),
    [scopedSales, currentMtdBilled, trendRange, customStartDate, customEndDate],
  );

  const availableOwners = useMemo(() => {
    const set = new Set<string>();
    customers.forEach((c) => {
      const o = extractOwnerFromTags(c.tags);
      if (o) set.add(o);
    });
    if (user?.email) set.add(user.email.split('@')[0]);
    return Array.from(set).sort();
  }, [customers, user?.email]);

  const selectedPartner = allPartners.find((p) => p.id === selectedPartnerId) ?? null;
  const selectedTerritoryPartners = useMemo(
    () =>
      selectedTerritoryState
        ? allPartners.filter((p) => p.territory === selectedTerritoryState)
        : [],
    [allPartners, selectedTerritoryState],
  );

  const handleOpenFullProfile = (partnerId: string, tab = 'overview') => {
    const fullCustomer = customers.find((c) => c.id === partnerId);
    if (fullCustomer) {
      setSelectedPartnerId(null);
      setSelectedTerritoryState(null);
      setDrilldownKpi(null);
      openDetailModal(fullCustomer, tab);
    }
  };

  const handleScheduleFollowUp = (partner: FranchisePartner) => {
    const defaultDue = new Date();
    defaultDue.setDate(defaultDue.getDate() + 1);
    const defaultNote =
      partner.overdueAmount > 0
        ? `Collect overdue ₹${partner.overdueAmount.toLocaleString('en-IN')}${
            partner.oldestOverdueInvoiceNo ? ` (${partner.oldestOverdueInvoiceNo})` : ''
          }`
        : `Follow up with ${partner.name} for monthly order`;
    openAddTaskModal({
      customerId: partner.id,
      task: defaultNote,
      dueDate: toDateTimeLocalInput(defaultDue),
    });
  };

  const handlePartnerAction = (partner: FranchisePartner, action: PartnerActionType) => {
    if (action === 'open-overdue-invoices') {
      handleOpenFullProfile(partner.id, 'invoices');
    } else if (action === 'schedule-follow-up') {
      handleScheduleFollowUp(partner);
    } else {
      setSelectedPartnerId(partner.id);
    }
  };

  const handleAttentionAction = (item: AttentionItem) => {
    if (!item.partnerId) {
      if (item.filterStatus) setStatusFilter(item.filterStatus);
      return;
    }
    const partner = allPartners.find((p) => p.id === item.partnerId);
    if (!partner) return;
    if (item.actionType === 'open-overdue-invoices') {
      handleOpenFullProfile(partner.id, 'invoices');
    } else if (item.actionType === 'schedule-follow-up') {
      handleScheduleFollowUp(partner);
    } else {
      setSelectedPartnerId(partner.id);
    }
  };

  const handleAssignOwner = async (partnerId: string, ownerName: string) => {
    const customer = customers.find((c) => c.id === partnerId);
    if (!customer) return;
    const baseTags = (customer.tags || []).filter((t) => !t.toLowerCase().startsWith('owner:'));
    const nextTags = ownerName ? [...baseTags, `Owner:${ownerName}`] : baseTags;
    try {
      await updateCustomerTags(partnerId, nextTags);
      addToast(ownerName ? `Assigned ${ownerName} to ${customer.firmName}` : 'Cleared owner assignment', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to assign owner', 'error');
      throw err;
    }
  };

  const handleCreateClient = async (input: NewClientInput) => {
    try {
      await addCustomer({
        firmName: input.name,
        personName: input.contactName,
        contact: input.phone,
        email: input.email || undefined,
        state: input.territory,
        district: input.district || 'Central',
        monopolyStatus: input.division === 'Monopoly' ? 'Monopoly' : 'Non-Monopoly',
        tier: input.tier || 'Bronze',
      });
      addToast(`${input.name} added successfully`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to add client', 'error');
      throw err;
    }
  };

  const handleLogFollowUp = async (partnerId: string, note: string) => {
    try {
      await addRemark(partnerId, note);
      addToast('Follow-up note saved', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to save follow-up', 'error');
      throw err;
    }
  };

  const lastRefreshedLabel = useMemo(() => {
    if (!lastSyncedAt) return undefined;
    const d = new Date(lastSyncedAt);
    if (Number.isNaN(d.getTime())) return undefined;
    return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  }, [lastSyncedAt]);

  return (
    <div className="flex flex-col gap-6">
      {authError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive-soft p-4 text-destructive">
          <h3 className="font-semibold text-sm mb-1">Authentication Database Error</h3>
          <p className="text-xs mb-2">Please check Supabase permissions or take a screenshot for support:</p>
          <code className="block bg-card/70 p-2 rounded text-xs break-all">{authError}</code>
        </div>
      )}

      {crmError && !isDemoMode && (
        <div className="rounded-lg border border-warning-border bg-warning-soft p-4 text-warning">
          <h3 className="font-semibold text-sm mb-1">Data Fetching Error</h3>
          <p className="text-xs mb-2">We could not load your live CRM data.</p>
          <code className="block bg-card/80 p-2 rounded text-xs break-all mb-3">{crmError}</code>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={retryLoadData}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer"
            >
              Refresh Session &amp; Retry
            </button>
            <button
              type="button"
              onClick={enterDemoMode}
              className="inline-flex items-center gap-1.5 rounded-md border border-warning-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <FlaskConical className="size-3.5" />
              Load Demo Data
            </button>
            <button
              type="button"
              onClick={signOut}
              className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Sign Out &amp; Re-login
            </button>
          </div>
        </div>
      )}

      {!loading && !crmError && !isDemoMode && customers.length === 0 && (
        <div className="rounded-lg border border-border border-l-4 border-l-primary bg-card p-5 shadow-xs">
          <h3 className="font-semibold text-base text-foreground mb-1">No Portfolio Accounts Returned</h3>
          <p className="text-sm text-muted-foreground mb-3">
            Signed in as <strong className="text-foreground">{user?.email}</strong> (Role: {userRole || 'loading...'}, Session:{' '}
            {session?.access_token ? 'Active' : 'Missing'}), but Supabase returned 0 customer rows.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={retryLoadData}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer"
            >
              Refresh Session &amp; Retry
            </button>
            <button
              type="button"
              onClick={enterDemoMode}
              className="inline-flex items-center gap-1.5 rounded-md border border-warning-border bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning hover:opacity-90 cursor-pointer"
            >
              <FlaskConical className="size-3.5" />
              Load Demo Data (Test Features)
            </button>
            <button
              type="button"
              onClick={signOut}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Sign Out &amp; Re-login
            </button>
          </div>
        </div>
      )}

      <PageHeader
        title="Commercial Overview"
        subtitle="Reconciled sales pacing, pharma compliance blockers, and territory gap tracking."
        filters={filters}
        filterOptions={{
          periods: [
            { value: 'this-month', label: `This month (${periodMonthLabel})` },
            { value: 'last-30d', label: 'Last 30 days' },
            { value: 'last-90d', label: 'Last 90 days' },
            { value: 'all', label: 'All recorded sales' },
          ],
          territories: territoryOptions,
          divisions: divisionOptions,
        }}
        dataSourceNote={
          isDemoMode
            ? `Demo dataset · ${scopedCustomers.length} sample accounts`
            : `Live Supabase · ${scopedCustomers.length} accounts`
        }
        lastRefreshedLabel={lastRefreshedLabel}
        onRefresh={retryLoadData}
        onFilterChange={setFilters}
        onCreateNew={() => setIsAddClientOpen(true)}
      />

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          <KpiGrid metrics={kpis} onMetricClick={(metric) => setDrilldownKpi(metric.id)} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <SalesTargetCard
                target={{
                  periodLabel: `${periodMonthLabel} (${scopeLabel})`,
                  badgeLabel: isDemoMode ? 'Demo goal' : 'Monthly goal',
                  billed: currentMtdBilled,
                  target: scopedMonthlyTarget,
                  targetToDate,
                  dayOfMonth,
                  daysInMonth,
                  requiredDailyRunRate,
                  source: 'Target from Settings',
                }}
              />
            </div>
            <div className="lg:col-span-2">
              <AttentionCard
                items={attentionItems}
                footnote={
                  attentionItems.length > 0
                    ? 'Click an item to inspect partner, assign owner, or schedule follow-up.'
                    : undefined
                }
                onSelectItem={(item) => {
                  if (item.partnerId) setSelectedPartnerId(item.partnerId);
                }}
                onItemAction={handleAttentionAction}
              />
            </div>
          </div>

          <FranchiseTable
            partners={visiblePartners}
            totalCount={allPartners.length}
            subtitle={`${visiblePartners.length} of ${allPartners.length} franchise partners · Sorted by overdue collectibles`}
            statusFilter={statusFilter}
            searchQuery={searchQuery}
            footnote="Click any row to assign owner, schedule follow-up, or log call notes directly."
            onStatusFilterChange={setStatusFilter}
            onRowClick={(partner) => setSelectedPartnerId(partner.id)}
            onAction={handlePartnerAction}
            onExportCsv={() => downloadPartnersCsv(visiblePartners)}
            onClearFilters={() => {
              setSearchQuery('');
              setStatusFilter('all');
              setFilters({ ...filters, territory: 'all', division: 'all' });
            }}
          />

          <SalesTrendCard
            range={trendRange}
            series={activeTrendSeries}
            customStartDate={customStartDate}
            customEndDate={customEndDate}
            onCustomDateChange={(start, end) => {
              setCustomStartDate(start);
              setCustomEndDate(end);
            }}
            onRangeChange={setTrendRange}
          />

          <TerritoryCard
            territories={territories}
            onSelectTerritory={(stateName) => setSelectedTerritoryState(stateName)}
          />
        </>
      )}

      {/* Partner Quick Action & Owner Assignment Drawer */}
      <PartnerDrawer
        partner={selectedPartner}
        availableOwners={availableOwners}
        onClose={() => setSelectedPartnerId(null)}
        onAction={handlePartnerAction}
        onAssignOwner={handleAssignOwner}
        onScheduleFollowUp={handleScheduleFollowUp}
        onOpenFullProfile={(partner, tab) => handleOpenFullProfile(partner.id, tab)}
        onLogFollowUp={handleLogFollowUp}
      />

      {/* Territory Contributing Partners Drawer */}
      <OverlayDialog
        open={selectedTerritoryState !== null}
        variant="drawer"
        title={selectedTerritoryState ? `${selectedTerritoryState} Partners` : 'Territory Breakdown'}
        description={`${selectedTerritoryPartners.length} contributing accounts in ${selectedTerritoryState ?? ''}`}
        onClose={() => setSelectedTerritoryState(null)}
      >
        <div className="flex flex-col gap-3">
          {selectedTerritoryPartners
            .slice()
            .sort((a, b) => b.billedThisMonth - a.billedThisMonth)
            .map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedTerritoryState(null);
                  setSelectedPartnerId(p.id);
                }}
                className="flex flex-col gap-2 rounded-lg border border-border p-3.5 text-left hover:bg-muted/50 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.district || p.territory} · Owner: {p.owner ?? 'Unassigned'}
                    </p>
                  </div>
                  <StatusPill tone={p.overdueAmount > 0 ? 'critical' : p.billedThisMonth > 0 ? 'info' : 'warning'}>
                    {p.overdueAmount > 0 ? 'Overdue' : p.billedThisMonth > 0 ? 'Active' : 'No order MTD'}
                  </StatusPill>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t border-border">
                  <div>
                    <span className="text-muted-foreground block">Billed MTD</span>
                    <span className="font-semibold tabular-nums">{formatINR(p.billedThisMonth)}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">6-Mo Avg</span>
                    <span className="font-medium tabular-nums">{formatINR(p.avg6MoSales)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-muted-foreground block">Overdue</span>
                    <span className={p.overdueAmount > 0 ? 'font-semibold text-destructive tabular-nums' : 'text-muted-foreground'}>
                      {p.overdueAmount > 0 ? formatINR(p.overdueAmount) : '—'}
                    </span>
                  </div>
                </div>
              </button>
            ))}
        </div>
      </OverlayDialog>

      {/* KPI Audit Drill-Down Modal */}
      <OverlayDialog
        open={drilldownKpi !== null}
        variant="modal"
        title={
          drilldownKpi === 'billed-sales'
            ? `Billed Sales Breakdown (${periodBadgeLabel})`
            : drilldownKpi === 'target-attainment'
              ? `Monthly Target Contributors (${shortMonthName})`
              : drilldownKpi === 'total-receivables'
                ? 'Receivables & Overdue Breakdown'
                : 'Active vs. Inactive Partners'
        }
        description={`Scoped to ${scopeLabel} · Click any partner to inspect`}
        onClose={() => setDrilldownKpi(null)}
      >
        <div className="flex flex-col divide-y divide-border">
          {drilldownKpi === 'billed-sales' && filters.period !== 'this-month' ? (
            periodLedgerStats.matchingSales.slice(0, 30).map((s) => {
              const cust = scopedCustomers.find((c) => c.id === s.customerId);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setDrilldownKpi(null);
                    if (cust) setSelectedPartnerId(cust.id);
                  }}
                  className="flex items-center justify-between py-2.5 text-left hover:bg-muted/50 px-1 rounded cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">{cust?.firmName || 'Customer'}</p>
                    <p className="text-xs text-muted-foreground">{s.date.slice(0, 10)}</p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-foreground">{formatINR(s.amount)}</span>
                </button>
              );
            })
          ) : (
            allPartners
              .slice()
              .sort((a, b) =>
                drilldownKpi === 'total-receivables'
                  ? b.overdueAmount - a.overdueAmount || b.outstanding - a.outstanding
                  : b.billedThisMonth - a.billedThisMonth,
              )
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setDrilldownKpi(null);
                    setSelectedPartnerId(p.id);
                  }}
                  className="flex items-center justify-between py-2.5 text-left hover:bg-muted/50 px-1 rounded cursor-pointer"
                >
                  <div className="min-w-0 pr-3">
                    <p className="text-sm font-medium text-foreground truncate">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.territory} · Owner: {p.owner ?? 'Unassigned'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {drilldownKpi === 'total-receivables' ? (
                      <>
                        <p className="text-sm font-semibold tabular-nums text-foreground">{formatINR(p.outstanding)}</p>
                        {p.overdueAmount > 0 && (
                          <p className="text-[11px] font-medium text-destructive tabular-nums">
                            {formatINR(p.overdueAmount)} overdue
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-semibold tabular-nums text-foreground">{formatINR(p.billedThisMonth)}</p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">Avg {formatINR(p.avg6MoSales)}</p>
                      </>
                    )}
                  </div>
                </button>
              ))
          )}
        </div>
      </OverlayDialog>

      <AddClientDialog
        open={isAddClientOpen}
        territories={allIndianStates}
        divisions={divisionOptions.filter((d) => d.value !== 'all')}
        onClose={() => setIsAddClientOpen(false)}
        onSubmit={handleCreateClient}
      />
    </div>
  );
};

export default Dashboard;
