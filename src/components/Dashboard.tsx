import React, { useMemo, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { indianStatesAndDistricts } from '../data/indianStatesAndDistricts';
import type { Customer, Sale } from '../types';
import { AddClientDialog } from './crm-dashboard/add-client-dialog';
import { AttentionCard } from './crm-dashboard/attention-card';
import { DashboardSkeleton } from './crm-dashboard/dashboard-skeleton';
import { downloadPartnersCsv } from './crm-dashboard/export-csv';
import { formatLakh } from './crm-dashboard/format';
import { FranchiseTable, type PartnerStatusFilter } from './crm-dashboard/franchise-table';
import { KpiGrid } from './crm-dashboard/kpi-grid';
import { PageHeader } from './crm-dashboard/page-header';
import { PartnerDrawer } from './crm-dashboard/partner-drawer';
import { SalesTargetCard } from './crm-dashboard/sales-target-card';
import { SalesTrendCard } from './crm-dashboard/sales-trend-card';
import { TerritoryCard } from './crm-dashboard/territory-card';
import type {
  AttentionItem,
  DashboardFilters,
  FranchisePartner,
  KpiMetric,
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

const parseLocalDate = (dateStr: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(dateStr);
};

function classifyCustomerStatus(c: Customer): {
  status: PartnerStatus;
  actionType: PartnerActionType;
  actionLabel: string;
} {
  if (c.outstandingBalance > 0 && (c.daysSinceLastOrder >= 30 || c.salesThisMonth === 0)) {
    return {
      status: 'overdue',
      actionType: 'review-collections',
      actionLabel: 'Review collections',
    };
  }
  if (c.salesThisMonth === 0 && c.daysSinceLastOrder >= 30) {
    return {
      status: 'reactivation',
      actionType: 'plan-reactivation',
      actionLabel: 'Plan reactivation',
    };
  }
  return {
    status: 'upsell',
    actionType: 'start-sales-follow-up',
    actionLabel: 'Start sales follow-up',
  };
}

function buildTrendSeries(
  sales: Sale[],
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
    footnote: `Total recorded sales in window: ${formatLakh(totalInRange)}`,
    partialNote: points.some((p) => p.isPartial) ? 'Current period is in progress.' : undefined,
  };
}

const Dashboard: React.FC = () => {
  const {
    customers,
    sales,
    tasks,
    userSettings,
    loading,
    crmError,
    retryLoadData,
    isDemoMode,
    enterDemoMode,
    searchQuery,
    setSearchQuery,
    addCustomer,
    addRemark,
    openDetailModal,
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
  const [isAddClientOpen, setIsAddClientOpen] = useState(false);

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

  const periodSalesTotal = useMemo(() => {
    const now = new Date();
    let cutoff: Date | null = null;
    if (filters.period === 'this-month') {
      cutoff = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (filters.period === 'last-30d') {
      cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    } else if (filters.period === 'last-90d') {
      cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90);
    }

    const ledgerSum = scopedSales
      .filter((s) => {
        if (!cutoff) return true;
        const sd = parseLocalDate(s.date);
        return !Number.isNaN(sd.getTime()) && sd >= cutoff;
      })
      .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

    if (filters.period === 'this-month' && ledgerSum === 0) {
      return scopedCustomers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0);
    }
    return ledgerSum > 0
      ? ledgerSum
      : scopedCustomers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0);
  }, [scopedSales, scopedCustomers, filters.period]);

  const monthlyTarget = userSettings?.monthlyRevenueTarget || 5000000;
  const currentMonthSales = useMemo(
    () => scopedCustomers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0),
    [scopedCustomers],
  );

  const kpis: KpiMetric[] = useMemo(() => {
    const receivables = scopedCustomers.reduce((sum, c) => sum + (Number(c.outstandingBalance) || 0), 0);
    const receivablesCount = scopedCustomers.filter((c) => (c.outstandingBalance || 0) > 0).length;
    const activeCount = scopedCustomers.filter((c) => (c.salesThisMonth || 0) > 0).length;
    const targetPct = monthlyTarget > 0 ? (currentMonthSales / monthlyTarget) * 100 : 0;

    return [
      {
        id: 'billed-sales',
        label: 'Billed sales',
        value: periodSalesTotal,
        format: 'inr-lakh',
        caption: `${scopedSales.length} recorded transactions`,
        icon: 'sales',
      },
      {
        id: 'target-attainment',
        label: 'Target attainment',
        value: targetPct,
        format: 'percent',
        caption: `Target ${formatLakh(monthlyTarget)} this month`,
        icon: 'target',
      },
      {
        id: 'total-receivables',
        label: 'Total receivables',
        value: receivables,
        format: 'inr-lakh',
        caption: `${receivablesCount} accounts with open balance`,
        icon: 'receivables',
      },
      {
        id: 'active-partners',
        label: 'Active partners',
        value: activeCount,
        total: scopedCustomers.length,
        format: 'fraction',
        caption: 'Ordered this month',
        icon: 'partners',
      },
    ];
  }, [periodSalesTotal, scopedSales.length, currentMonthSales, monthlyTarget, scopedCustomers]);

  const allPartners: FranchisePartner[] = useMemo(() => {
    return scopedCustomers.map((c) => {
      const cls = classifyCustomerStatus(c);
      return {
        id: c.id,
        name: c.firmName || c.name,
        contactName: c.personName || c.name,
        tier: c.tier || null,
        territory: c.state || 'Unknown',
        district: c.district,
        division: c.monopolyStatus || 'Non-Monopoly',
        daysSinceLastOrder: c.daysSinceLastOrder || 0,
        outstanding: c.outstandingBalance || 0,
        status: cls.status,
        owner: c.monopolyStatus === 'Monopoly' ? 'Monopoly' : 'Standard',
        phone: c.contact,
        email: c.email,
        nextAction: {
          type: cls.actionType,
          label: cls.actionLabel,
        },
      };
    });
  }, [scopedCustomers]);

  const visiblePartners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPartners.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return [p.name, p.contactName, p.territory, p.district || ''].some((f) =>
        f.toLowerCase().includes(q),
      );
    });
  }, [allPartners, statusFilter, searchQuery]);

  const attentionItems: AttentionItem[] = useMemo(() => {
    const items: AttentionItem[] = [];

    const topOverdue = [...allPartners]
      .filter((p) => p.status === 'overdue')
      .sort((a, b) => b.outstanding - a.outstanding)[0];
    if (topOverdue) {
      items.push({
        id: `att-overdue-${topOverdue.id}`,
        partnerId: topOverdue.id,
        title: topOverdue.name,
        detail: `${formatLakh(topOverdue.outstanding)} outstanding · ${topOverdue.daysSinceLastOrder}d since last order`,
        tone: 'critical',
        badgeLabel: 'Overdue',
      });
    }

    const overdueTask = tasks.find((t) => {
      if (t.completed) return false;
      const d = new Date(t.dueDate);
      return !Number.isNaN(d.getTime()) && d < new Date();
    });
    if (overdueTask) {
      items.push({
        id: `att-task-${overdueTask.id}`,
        partnerId: overdueTask.customerId,
        title: overdueTask.customerName || 'Pending Follow-up Task',
        detail: overdueTask.task,
        tone: 'warning',
        badgeLabel: 'Task due',
      });
    }

    const dormantCount = allPartners.filter((p) => p.status === 'reactivation').length;
    if (dormantCount > 0) {
      items.push({
        id: 'att-reactivation',
        filterStatus: 'reactivation',
        title: `${dormantCount} accounts need reactivation`,
        detail: 'No orders in 30+ days — prioritize call follow-ups',
        tone: 'warning',
        badgeLabel: 'Reactivation',
      });
    }

    const upsellCount = scopedCustomers.filter(
      (c) => c.salesThisMonth === 0 && c.outstandingBalance === 0,
    ).length;
    if (upsellCount > 0) {
      items.push({
        id: 'att-upsell',
        filterStatus: 'upsell',
        title: `${upsellCount} zero-dues upsell targets`,
        detail: 'Clean credit standing ready for fresh monthly indent',
        tone: 'info',
        badgeLabel: 'Upsell ready',
      });
    }

    return items.slice(0, 4);
  }, [allPartners, tasks, scopedCustomers]);

  const territories: TerritoryPerformance[] = useMemo(() => {
    const stateTotals = new Map<string, number>();
    scopedCustomers.forEach((c) => {
      const state = c.state || 'Unknown';
      stateTotals.set(state, (stateTotals.get(state) || 0) + (Number(c.salesThisMonth) || 0));
    });
    return Array.from(stateTotals.entries()).map(([state, amount]) => ({
      state,
      amount: amount > 0 ? amount : null,
    }));
  }, [scopedCustomers]);

  const activeTrendSeries = useMemo(
    () => buildTrendSeries(scopedSales, trendRange, customStartDate, customEndDate),
    [scopedSales, trendRange, customStartDate, customEndDate],
  );

  const selectedPartner = allPartners.find((p) => p.id === selectedPartnerId) ?? null;

  const handleOpenFullProfile = (partnerId: string, tab = 'overview') => {
    const fullCustomer = customers.find((c) => c.id === partnerId);
    if (fullCustomer) {
      setSelectedPartnerId(null);
      openDetailModal(fullCustomer, tab);
    }
  };

  const handlePartnerAction = (partner: FranchisePartner, action: PartnerActionType) => {
    const tab = action === 'review-collections' ? 'invoices' : 'remarks';
    handleOpenFullProfile(partner.id, tab);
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

  const periodMonthLabel = new Date().toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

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
        subtitle="Sales performance, receivables and franchise follow-ups."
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
        onFilterChange={setFilters}
        onCreateNew={() => setIsAddClientOpen(true)}
      />

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          <KpiGrid metrics={kpis} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <SalesTargetCard
                target={{
                  periodLabel: periodMonthLabel,
                  badgeLabel: isDemoMode ? 'Demo goal' : 'Monthly goal',
                  billed: currentMonthSales,
                  target: monthlyTarget,
                  source: 'Configured in Settings',
                  note:
                    currentMonthSales >= monthlyTarget
                      ? 'Monthly revenue target achieved.'
                      : `${Math.round((currentMonthSales / Math.max(monthlyTarget, 1)) * 100)}% of monthly revenue target billed so far.`,
                }}
              />
            </div>
            <div className="lg:col-span-2">
              <AttentionCard
                items={attentionItems}
                footnote={
                  attentionItems.length > 0
                    ? 'Click any item to open account actions or filter follow-ups.'
                    : undefined
                }
                onItemClick={(item) => {
                  if (item.partnerId) {
                    setSelectedPartnerId(item.partnerId);
                  } else if (item.filterStatus) {
                    setStatusFilter(item.filterStatus);
                  }
                }}
              />
            </div>
          </div>

          <FranchiseTable
            partners={visiblePartners}
            totalCount={allPartners.length}
            subtitle={`${visiblePartners.length} of ${allPartners.length} franchise partners shown`}
            statusFilter={statusFilter}
            searchQuery={searchQuery}
            footnote="Click any row to open quick follow-up notes, or choose Suggested next action to inspect invoices and remarks."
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

          <TerritoryCard territories={territories} />
        </>
      )}

      <PartnerDrawer
        partner={selectedPartner}
        onClose={() => setSelectedPartnerId(null)}
        onAction={handlePartnerAction}
        onOpenFullProfile={(partner) => handleOpenFullProfile(partner.id, 'overview')}
        onLogFollowUp={handleLogFollowUp}
      />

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
