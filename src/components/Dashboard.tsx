import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookmarkCheck,
  Calendar,
  ChevronDown,
  Download,
  Eye,
  FileSpreadsheet,
  Filter,
  FlaskConical,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { buildStateFilterOptions, indianStatesAndDistricts, resolveMasterStateName } from '../data/indianStatesAndDistricts';
import type { Customer, Invoice, Payment, Sale, Task } from '../types';
import { ActionQueueDrawer } from './crm-dashboard/action-queue-drawer';
import { AddClientDialog } from './crm-dashboard/add-client-dialog';
import { useCallModeSession } from '../hooks/useCallModeSession';
import { CompanyTargetsCommandCard } from './crm-dashboard/company-targets-command-card';
import { DashboardSkeleton } from './crm-dashboard/dashboard-skeleton';
import { DivisionTerritoryMixTab } from './crm-dashboard/division-territory-mix-tab';
import { EntityRecordDrawer, type FullRecordTarget } from './crm-dashboard/entity-record-drawer';
import { ExecutiveMyDayDesk } from './crm-dashboard/executive-my-day-desk';
import { ExecutivePulseKpis } from './crm-dashboard/executive-pulse-kpis';
import { FounderControlStrip } from './crm-dashboard/founder-control-strip';
import {
  decideProformaApproval,
  decideRateApproval,
  fetchFounderControlData,
  type FounderControlSnapshot,
} from '../services/founderControlApi';
import { openBoardroomPdfSnapshot } from './crm-dashboard/boardroom-snapshot-print';
import {
  downloadDashboardXlsx,
  downloadExecutivesCsv,
  downloadPartnersCsv,
  downloadTerritoriesCsv,
} from './crm-dashboard/export-csv';
import { computeDaysSinceOrderDate, formatOrderRecency } from '../lib/orderRecency';
import { formatINR, formatIstTime, formatLakh } from './crm-dashboard/format';
import { FranchiseTable, type WorklistCounts } from './crm-dashboard/franchise-table';
import { MorningBriefBar } from './crm-dashboard/morning-brief-bar';
import { OwnerExceptionBriefCard } from './crm-dashboard/owner-exception-brief-card';
import { OpsGrowthBridgeTab } from './crm-dashboard/ops-growth-bridge-tab';
import { OverlayDialog } from './crm-dashboard/overlay-dialog';
import { StatusPill } from './crm-dashboard/panel';
import { PartnerComparisonDrawer } from './crm-dashboard/partner-comparison-drawer';
import { PartnerDrawer, type DrawerSection } from './crm-dashboard/partner-drawer';
import { PriorityActionRadar } from './crm-dashboard/priority-action-radar';
import { ReceivablesAgingCard } from './crm-dashboard/receivables-aging-card';
import { SalesTrendCard } from './crm-dashboard/sales-trend-card';
import { type MatrixViewMode, TerritoryCard } from './crm-dashboard/territory-card';
import {
  aggregateNormalizedTerritories,
  computeEomRunRate,
} from '../lib/commercialCockpitHelpers';
import { buildReconciledOrders } from '../lib/analyticsHubEngine';
import {
  computeTerritoryCommandData,
  exportVacantDistrictsMetaAdsCsv,
} from '../lib/territoryIntelligence';
import {
  computeBilledSalesSparkline,
  computeCumulativeMtdSparkline,
  computeDivisionRevenueMix,
  computePartnerActivityDots,
  computeReceivablesAgingBuckets,
  computeTopSellingSkus,
} from '../lib/commercialOverviewMetrics';
import {
  clearAllResolvedAlerts,
  DEFAULT_TIER_THRESHOLDS,
  fetchDashboardOpsPulse,
  loadDashboardGovernance,
  loadLocalResolvedAlerts,
  loadLocalStateQuotas,
  loadLocalTierThresholds,
  persistExecutiveQuota,
  persistExecutiveRole,
  persistResolvedAlert,
  persistStateQuota,
  persistTierThresholds,
} from '../services/dashboardGovernanceApi';
import {
  computeSeasonalPacingTarget,
  extractOwnerTag,
  recommendOwnerForTerritory,
} from '../lib/pacingAndRouting';
import { parseActivityRemark } from '../lib/activityTelemetry';
import { parseTaskMetadata } from '../lib/taskMetadata';
import {
  buildPartnerComparisonProfile,
  computePartnerTrajectory,
  type PartnerComparisonData,
} from '../lib/partnerTrajectory';
import { extractPartnerMeta } from '../lib/partnerMetadata';
import {
  computeZeroBilledSummary,
  formatCleanTerritoryLabel,
  formatShortMonthYear,
  isPartnerSilentChurnRisk,
  matchesZeroBilledSegment,
  resolvePartnerCurrentMtd,
  sortZeroBilledPartners,
  type ZeroBilledSegment,
  type ZeroBilledSortPreset,
} from '../lib/zeroBilledHelpers';
import {
  type ExecutiveRole,
  getExecutiveQuotas,
  getExecutiveRoles,
  getOverdueFollowUpDays,
} from '../lib/workspace';
import type {
  AttentionBadge,
  AttentionFilterCategory,
  AttentionItem,
  AttentionTone,
  DashboardFilters,
  DashboardOpsPulse,
  DashboardSelection,
  ExecutivePerformance,
  FranchisePartner,
  KpiMetric,
  MtdComparison,
  NewClientInput,
  PartnerActionType,
  PartnerMonthlyPoint,
  PartnerStatus,
  ReceivablesAgingBucket,
  SalesTrendPoint,
  SalesTrendSeries,
  TerritoryPerformance,
  TierThresholds,
  TrendRange,
  WorklistTab,
} from './crm-dashboard/types';

const DEFAULT_EXECUTIVE_OPTIONS: string[] = [];

function loadResolvedAttentionMap(): Record<string, string> {
  return loadLocalResolvedAlerts();
}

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

function classifyCustomerAccount(
  c: Customer,
  overdueAmount: number,
  owner: string | null,
  cohort: 'Scaling' | 'Steady' | 'Slipping' | 'At-Risk',
  isSilentChurnRisk: boolean,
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
  if (!owner && (c.outstandingBalance > 0 || (c.daysSinceLastOrder !== null && c.daysSinceLastOrder >= 20))) {
    return {
      status: 'reactivation',
      actionType: 'assign-owner',
      actionLabel: 'Assign owner',
    };
  }
  // P0 FIX: Never label Never-ordered, Silent-churn, or Slipping accounts as "Upsell ready"!
  if (c.daysSinceLastOrder === null && (Number(c.salesThisMonth) || 0) <= 0 && (Number(c.avg6MoSales) || 0) <= 0) {
    return {
      status: 'onboarding',
      actionType: 'schedule-follow-up',
      actionLabel: 'Schedule onboarding call',
    };
  }
  if (
    isSilentChurnRisk ||
    cohort === 'At-Risk' ||
    ((Number(c.salesThisMonth) || 0) <= 0 && c.daysSinceLastOrder !== null && c.daysSinceLastOrder >= 30)
  ) {
    return {
      status: 'reactivation',
      actionType: 'schedule-follow-up',
      actionLabel: 'Reactivation follow-up',
    };
  }
  if (cohort === 'Slipping') {
    return {
      status: 'cooling',
      actionType: 'schedule-follow-up',
      actionLabel: 'Check slipping cadence',
    };
  }
  if (cohort === 'Scaling' || (Number(c.salesThisMonth) || 0) > (Number(c.avg6MoSales) || 0) * 1.15) {
    return {
      status: 'upsell',
      actionType: 'schedule-follow-up',
      actionLabel: 'Schedule upsell pitch',
    };
  }
  return {
    status: 'active',
    actionType: 'schedule-follow-up',
    actionLabel: 'Schedule follow-up',
  };
}

function buildMtdComparison(
  sales: Sale[],
  authoritativeCurrentMtd: number,
  cutoffEnd: Date,
): MtdComparison {
  const day = cutoffEnd.getDate();
  const currentMonthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0);

  const prevMonthFirst = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() - 1, 1, 0, 0, 0, 0);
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
    if (sd >= currentMonthStart && sd <= cutoffEnd) {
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

  const curMonthName = cutoffEnd.toLocaleDateString('en-US', { month: 'short' });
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
  payments: Payment[],
  authoritativeCurrentMtd: number,
  monthlyTarget: number,
  cutoffEnd: Date,
  range: TrendRange,
  customStart: string,
  customEnd: string,
  comparePartner?: { id: string; name: string; mtd: number } | null,
): SalesTrendSeries {
  const end = new Date(cutoffEnd.getTime());
  let start = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 0, 0, 0, 0);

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
        start = new Date(end.getFullYear(), end.getMonth() - 2, 1, 0, 0, 0, 0);
        break;
      case '1y':
        // Exactly 12 monthly buckets (11 prior months + current month)
        start = new Date(end.getFullYear(), end.getMonth() - 11, 1, 0, 0, 0, 0);
        break;
      case '6m':
      default:
        start = new Date(end.getFullYear(), end.getMonth() - 5, 1, 0, 0, 0, 0);
        break;
    }
  }

  const diffDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  let mode: 'daily' | 'weekly' | 'monthly' = 'monthly';
  if (diffDays <= 14) mode = 'daily';
  else if (diffDays <= 45) mode = 'weekly';

  const buckets = new Map<
    string,
    { label: string; value: number; collections: number; compareValue: number; isPartial: boolean }
  >();

  if (mode === 'daily') {
    for (let i = 0; i < diffDays; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = toLocalIsoDate(d);
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      buckets.set(key, { label, value: 0, collections: 0, compareValue: 0, isPartial: i === diffDays - 1 });
    }
    sales.forEach((s) => {
      const sd = parseLocalDate(s.date);
      if (Number.isNaN(sd.getTime()) || sd < start || sd > end) return;
      const bucket = buckets.get(toLocalIsoDate(sd));
      if (bucket) {
        const amt = Number(s.amount) || 0;
        bucket.value += amt;
        if (comparePartner && s.customerId === comparePartner.id) bucket.compareValue += amt;
      }
    });
    payments.forEach((p) => {
      const pd = parseLocalDate(p.date);
      if (Number.isNaN(pd.getTime()) || pd < start || pd > end) return;
      const bucket = buckets.get(toLocalIsoDate(pd));
      if (bucket) {
        bucket.collections += Number(p.amount) || 0;
      }
    });
  } else if (mode === 'weekly') {
    const weeks = Math.max(1, Math.ceil(diffDays / 7));
    for (let w = 0; w < weeks; w++) {
      const bucketKey = `W${w + 1}`;
      buckets.set(bucketKey, { label: `Week ${w + 1}`, value: 0, collections: 0, compareValue: 0, isPartial: w === weeks - 1 });
    }
    sales.forEach((s) => {
      const sd = parseLocalDate(s.date);
      if (Number.isNaN(sd.getTime()) || sd < start || sd > end) return;
      const dayIdx = Math.floor((sd.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
      const weekIdx = Math.min(weeks - 1, Math.max(0, Math.floor(dayIdx / 7)));
      const bucket = buckets.get(`W${weekIdx + 1}`);
      if (bucket) {
        const amt = Number(s.amount) || 0;
        bucket.value += amt;
        if (comparePartner && s.customerId === comparePartner.id) bucket.compareValue += amt;
      }
    });
    payments.forEach((p) => {
      const pd = parseLocalDate(p.date);
      if (Number.isNaN(pd.getTime()) || pd < start || pd > end) return;
      const dayIdx = Math.floor((pd.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
      const weekIdx = Math.min(weeks - 1, Math.max(0, Math.floor(dayIdx / 7)));
      const bucket = buckets.get(`W${weekIdx + 1}`);
      if (bucket) {
        bucket.collections += Number(p.amount) || 0;
      }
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
      buckets.set(key, { label, value: 0, collections: 0, compareValue: 0, isPartial: key === endMonthKey });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    sales.forEach((s) => {
      const sd = parseLocalDate(s.date);
      if (Number.isNaN(sd.getTime()) || sd < start || sd > end) return;
      const key = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}`;
      const bucket = buckets.get(key);
      if (bucket) {
        const amt = Number(s.amount) || 0;
        bucket.value += amt;
        if (comparePartner && s.customerId === comparePartner.id) bucket.compareValue += amt;
      }
    });
    payments.forEach((p) => {
      const pd = parseLocalDate(p.date);
      if (Number.isNaN(pd.getTime()) || pd < start || pd > end) return;
      const key = `${pd.getFullYear()}-${String(pd.getMonth() + 1).padStart(2, '0')}`;
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.collections += Number(p.amount) || 0;
      }
    });
    const curBucket = buckets.get(endMonthKey);
    // P1 FIX: Reconcile current MTD bar strictly to authoritative customer MTD total even on partial ledger sync
    if (curBucket && authoritativeCurrentMtd > 0 && (curBucket.value === 0 || authoritativeCurrentMtd > curBucket.value)) {
      curBucket.value = authoritativeCurrentMtd;
    }
    if (curBucket && comparePartner && comparePartner.mtd > 0 && curBucket.compareValue === 0) {
      curBucket.compareValue = comparePartner.mtd;
    }
  }

  const bucketList = Array.from(buckets.values());
  const points: SalesTrendPoint[] = bucketList.map(({ label, value, collections, isPartial }) => ({
    label,
    value,
    collections,
    isPartial,
  }));
  const totalInRange = points.reduce((sum, p) => sum + p.value, 0);
  const subtitleMap: Record<TrendRange, string> = {
    '7d': 'Daily sales over the past 7 days',
    '1m': 'Weekly sales over the past 30 days',
    '3m': 'Monthly sales over the past 3 months',
    '6m': 'Monthly sales over the past 6 months',
    '1y': 'Monthly sales over 12 months (rolling year)',
    custom: 'Sales across selected date range',
  };

  return {
    subtitle: comparePartner
      ? `${subtitleMap[range]} · Comparing ${comparePartner.name}`
      : subtitleMap[range],
    startDate: toLocalIsoDate(start),
    endDate: toLocalIsoDate(end),
    isMonthly: mode === 'monthly',
    monthlyTarget: mode === 'monthly' && monthlyTarget > 0 ? monthlyTarget : undefined,
    points,
    comparisonSeries: comparePartner
      ? {
          partnerName: comparePartner.name,
          points: bucketList.map(({ label, compareValue, isPartial }) => ({
            label,
            value: compareValue,
            isPartial,
          })),
        }
      : undefined,
    mtdComparison: buildMtdComparison(sales, authoritativeCurrentMtd, cutoffEnd),
    footnote: `Total recorded sales in window: ${formatLakh(totalInRange)}`,
    partialNote: points.some((p) => p.isPartial) ? 'Current month is partial MTD (see above for same-day comparison).' : undefined,
  };
}

const Dashboard: React.FC = () => {
  const {
    customers,
    products,
    sales,
    invoices,
    allPayments,
    paymentCommitments,
    remarks,
    tasks,
    userSettings,
    updateSettings,
    loading,
    lastSyncedAt,
    crmError,
    retryLoadData,
    isDemoMode,
    enterDemoMode,
    searchQuery,
    setSearchQuery,
    addCustomer,
    updateCustomer,
    updateCustomerTags,
    updateCustomerFlag,
    addPaymentRecord,
    addTask,
    toggleTaskComplete,
    addRemark,
    openDetailModal,
  } = useApp();
  const {
    user,
    userRole,
    enterpriseRole,
    userDisplayName,
    userAuthorities,
    workspaceAccess,
    authError,
    session,
    signOut,
  } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    session: callModeSession,
    restartSession: restartCallSession,
  } = useCallModeSession('partner_crm');

  const [filters, setFilters] = useState<DashboardFilters>(() => ({
    period: searchParams.get('period') || 'this-month',
    territory: searchParams.get('territory') || 'all',
    district: searchParams.get('district') || 'all',
    division: searchParams.get('division') || 'all',
    owner: searchParams.get('owner') || 'all',
    tier: searchParams.get('tier') || 'all',
    cohort: searchParams.get('cohort') || 'all',
    paymentHealth: searchParams.get('pay') || 'all',
    dlStatus: searchParams.get('dl') || 'all',
  }));
  const [isAdvancedFiltersOpen, setIsAdvancedFiltersOpen] = useState(false);
  const [activePreset, setActivePreset] = useState<string>('default');
  // Default worklist tab to 'needs-action' so urgent work surfaces first
  const [worklistTab, setWorklistTab] = useState<WorklistTab>('needs-action');
  const [zeroBilledSegment, setZeroBilledSegment] = useState<ZeroBilledSegment>('all');
  const [zeroBilledSort, setZeroBilledSort] = useState<ZeroBilledSortPreset>('risk');
  const [trendRange, setTrendRange] = useState<TrendRange>('1y');
  const [activeSelection, setActiveSelection] = useState<DashboardSelection | null>(null);
  const [matrixViewMode, setMatrixViewMode] = useState<MatrixViewMode>('territory');
  const [fullRecordTarget, setFullRecordTarget] = useState<FullRecordTarget>(null);
  const [execQuotas, setExecQuotas] = useState<Record<string, number>>(() => getExecutiveQuotas());
  const [execRoles, setExecRoles] = useState<Record<string, ExecutiveRole>>(() => getExecutiveRoles());
  const [stateQuotas, setStateQuotas] = useState<Record<string, number>>(() => loadLocalStateQuotas());
  const [tierThresholds, setTierThresholds] = useState<TierThresholds>(() => loadLocalTierThresholds());
  const [isTierSettingsOpen, setIsTierSettingsOpen] = useState(false);
  const [tierDraft, setTierDraft] = useState<TierThresholds>(() => loadLocalTierThresholds());
  const [isRoutingUnassigned, setIsRoutingUnassigned] = useState(false);
  const [compareDrawerPartnerIds, setCompareDrawerPartnerIds] = useState<string[]>([]);
  const [isSyncingTiers, setIsSyncingTiers] = useState(false);
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 2);
    return toLocalIsoDate(d);
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => toLocalIsoDate(new Date()));

  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [drawerSection, setDrawerSection] = useState<DrawerSection>('overview');
  const [selectedTerritoryState, setSelectedTerritoryState] = useState<string | null>(null);
  const [drilldownKpi, setDrilldownKpi] = useState<KpiMetric['id'] | null>(null);
  const [selectedMonthBucket, setSelectedMonthBucket] = useState<string | null>(null);
  const [isAddClientOpen, setIsAddClientOpen] = useState(false);
  const [isActionQueueOpen, setIsActionQueueOpen] = useState(false);
  const [isFilterPopoverOpen, setIsFilterPopoverOpen] = useState(false);
  const [intelligenceTab, setIntelligenceTab] = useState<'trajectory' | 'aging' | 'mix' | 'ops'>('trajectory');
  const [radarExternalTab, setRadarExternalTab] = useState<'priority' | 'late-calls' | 'overdue-ar' | 'churn' | 'dl-expiry' | 'unassigned' | null>(null);
  const [ledgerTab, setLedgerTab] = useState<'queue' | 'matrix'>('queue');
  const [activeAgingBucket, setActiveAgingBucket] = useState<ReceivablesAgingBucket['key'] | null>(null);
  const [showSuperAdminMargin, setShowSuperAdminMargin] = useState(false);
  const [opsPulse, setOpsPulse] = useState<DashboardOpsPulse>({
    margSyncRuns: [],
    latestMargSyncAt: null,
    margSyncHoursAgo: null,
    margSyncAvailable: false,
    proformaPipeline: null,
    growthBridge: {
      totalOpenLeads: 0,
      qualifiedCount: 0,
      monopolyReservedCount: 0,
      convertedMtdCount: 0,
      pipelineValue: 0,
      activeLeadDistrictKeys: [],
      available: false,
    },
    activityTelemetryByOwner: {},
    telemetrySource: 'remarks_fallback',
    fetchedAt: new Date().toISOString(),
  });
  const [resolvedAttentionMap, setResolvedAttentionMap] = useState<Record<string, string>>(() =>
    loadResolvedAttentionMap(),
  );

  const isOwnerSuperAdmin =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    enterpriseRole === 'super_admin';
  const isAdminOrManager =
    isOwnerSuperAdmin ||
    enterpriseRole === 'sales_manager' ||
    userRole === 'admin' ||
    userRole === 'manager';
  const canExportData =
    isAdminOrManager || userAuthorities?.can_export_data === true;

  const [previewExecName, setPreviewExecName] = useState<string | null>(null);
  const [founderSnapshot, setFounderSnapshot] = useState<FounderControlSnapshot>({
    rateApprovals: [],
    proformaApprovals: [],
    pendingSignupsCount: 0,
    inventoryRisk: { nearExpiryCount: 0, zeroStockCount: 0, totalAtRiskQty: 0, available: false },
    teamPulseToday: {
      activeRepsCount: 0,
      totalDials: 0,
      connectedCalls: 0,
      whatsappSent: 0,
      connectRatePct: null,
      byExec: {},
      available: false,
    },
    incentiveSlabs: [],
    openLeads: [],
    myRateDecisions: [],
  });

  const refreshFounderSnapshot = async () => {
    const snap = await fetchFounderControlData({
      isDemoMode,
      isAdminOrManager,
      isSuperAdmin: isOwnerSuperAdmin,
      currentExecName: previewExecName || userDisplayName || user?.email?.split('@')[0] || '',
    });
    setFounderSnapshot(snap);
  };

  useEffect(() => {
    let cancelled = false;
    void fetchFounderControlData({
      isDemoMode,
      isAdminOrManager,
      isSuperAdmin: isOwnerSuperAdmin,
      currentExecName: previewExecName || userDisplayName || user?.email?.split('@')[0] || '',
    }).then((snap) => {
      if (!cancelled) setFounderSnapshot(snap);
    });
    return () => {
      cancelled = true;
    };
  }, [isDemoMode, isAdminOrManager, isOwnerSuperAdmin, previewExecName, userDisplayName, user?.email, lastSyncedAt]);

  // Persist key dashboard filters in URL query params so bookmarks & reloads keep state
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    let changed = false;
    const syncKey = (k: string, val: string, def: string) => {
      const cur = next.get(k);
      if (val === def) {
        if (cur !== null) {
          next.delete(k);
          changed = true;
        }
      } else if (cur !== val) {
        next.set(k, val);
        changed = true;
      }
    };
    syncKey('period', filters.period, 'this-month');
    syncKey('territory', filters.territory, 'all');
    syncKey('district', filters.district, 'all');
    syncKey('division', filters.division, 'all');
    syncKey('owner', filters.owner, 'all');
    syncKey('tier', filters.tier, 'all');
    syncKey('cohort', filters.cohort, 'all');
    syncKey('pay', filters.paymentHealth, 'all');
    syncKey('dl', filters.dlStatus, 'all');
    if (changed) setSearchParams(next, { replace: true });
  }, [filters, searchParams, setSearchParams]);

  // Load Supabase Phase 12 Governance settings (quotas, state quotas, roles, resolved alerts, tier cutoffs)
  useEffect(() => {
    let cancelled = false;
    void loadDashboardGovernance().then((snap) => {
      if (cancelled) return;
      setExecQuotas(snap.execQuotas);
      setExecRoles(snap.execRoles);
      setStateQuotas(snap.stateQuotas);
      setResolvedAttentionMap(snap.resolvedAlerts);
      setTierThresholds(snap.tierThresholds);
      setTierDraft(snap.tierThresholds);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Load live Operational Pulse (Marg sync health, open proformas, Growth bridge, activity telemetry)
  useEffect(() => {
    let cancelled = false;
    void fetchDashboardOpsPulse(isDemoMode, new Date()).then((pulse) => {
      if (!cancelled) setOpsPulse(pulse);
    });
    return () => {
      cancelled = true;
    };
  }, [isDemoMode, lastSyncedAt]);

  // Single consistent dated cutoff used across KPIs, Trend chart, and Target pacing
  const now = new Date();
  const cutoffEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const dayOfMonth = cutoffEnd.getDate();
  const daysInMonth = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() + 1, 0).getDate();
  const remainingDaysAfterToday = Math.max(0, daysInMonth - dayOfMonth);
  const periodMonthLabel = cutoffEnd.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const shortMonthName = cutoffEnd.toLocaleDateString('en-US', { month: 'short' });
  const currentUserName = user?.email?.split('@')[0]?.toLowerCase() || '';

  const territoryOptions = useMemo(() => {
    const opts = buildStateFilterOptions(customers);
    return [{ value: 'all', label: 'All States & UTs (36)' }, ...opts.map((o) => ({ value: o.value, label: o.label }))];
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

  const availableOwners = useMemo(() => {
    const set = new Set<string>();
    customers.forEach((c) => {
      const o = extractOwnerTag(c.tags);
      if (o) set.add(o);
    });
    if (user?.email) set.add(user.email.split('@')[0]);
    return Array.from(set).sort();
  }, [customers, user?.email]);

  const assignableOwners = useMemo(() => {
    const extras = availableOwners.filter((o) => !DEFAULT_EXECUTIVE_OPTIONS.includes(o));
    return [...DEFAULT_EXECUTIVE_OPTIONS, ...extras];
  }, [availableOwners]);

  const ownerOptions = useMemo(
    () => [
      { value: 'all', label: 'All executives' },
      { value: 'unassigned', label: 'Unassigned only' },
      ...availableOwners.map((o) => ({ value: o, label: o })),
    ],
    [availableOwners],
  );

  const districtOptions = useMemo(() => {
    const set = new Set<string>();
    customers.forEach((c) => {
      if (filters.territory !== 'all' && resolveMasterStateName(c.state) !== filters.territory) return;
      if (c.district && c.district.trim()) set.add(c.district.trim());
    });
    return Array.from(set).sort();
  }, [customers, filters.territory]);

  // Territory + division + district scope (used by Executive Leaderboard so all reps remain visible for 1-click slicing)
  const territoryDivisionCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (filters.territory !== 'all' && resolveMasterStateName(c.state) !== filters.territory) return false;
      if (filters.district !== 'all' && (c.district || '').trim() !== filters.district) return false;
      if (filters.division !== 'all' && c.monopolyStatus !== filters.division) return false;
      return true;
    });
  }, [customers, filters.territory, filters.district, filters.division]);

  const scopedCustomers = useMemo(() => {
    return territoryDivisionCustomers.filter((c) => {
      const owner = extractOwnerTag(c.tags);
      if (filters.owner === 'unassigned') return !owner;
      if (filters.owner !== 'all' && owner !== filters.owner) return false;
      return true;
    });
  }, [territoryDivisionCustomers, filters.owner]);

  const scopedCustomerIds = useMemo(() => new Set(scopedCustomers.map((c) => c.id)), [scopedCustomers]);

  const scopedSales = useMemo(
    () =>
      sales.filter((s) => {
        if (!scopedCustomerIds.has(s.customerId)) return false;
        const sd = parseLocalDate(s.date);
        return !Number.isNaN(sd.getTime()) && sd <= cutoffEnd;
      }),
    [sales, scopedCustomerIds, dayOfMonth],
  );

  const scopedPayments = useMemo(
    () =>
      allPayments.filter((p) => {
        if (!scopedCustomerIds.has(p.customerId)) return false;
        const pd = parseLocalDate(p.date);
        return !Number.isNaN(pd.getTime()) && pd <= cutoffEnd;
      }),
    [allPayments, scopedCustomerIds, dayOfMonth],
  );

  const reconciledScopedOrders = useMemo(
    () => buildReconciledOrders(scopedSales, invoices, scopedCustomerIds),
    [scopedSales, invoices, scopedCustomerIds],
  );

  // Reconciled active sales dataset (invoices + non-overlapping sales rows, zero double-counting)
  const reconciledScopedSales = useMemo<Sale[]>(
    () =>
      reconciledScopedOrders
        .filter((o) => !Number.isNaN(o.dateObj.getTime()) && o.dateObj <= cutoffEnd)
        .map((o) => ({
          id: o.id,
          customerId: o.customerId,
          amount: o.amount,
          date: o.date,
        })),
    [reconciledScopedOrders, dayOfMonth],
  );

  const periodLedgerStats = useMemo(() => {
    let cutoffStart: Date | null = null;
    if (filters.period === 'this-month') {
      cutoffStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0);
    } else if (filters.period === 'last-30d') {
      cutoffStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate() - 29, 0, 0, 0, 0);
    } else if (filters.period === 'last-90d') {
      cutoffStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate() - 89, 0, 0, 0, 0);
    }

    const matchingSales = reconciledScopedSales.filter((s) => {
      if (!cutoffStart) return true;
      const sd = parseLocalDate(s.date);
      return !Number.isNaN(sd.getTime()) && sd >= cutoffStart && sd <= cutoffEnd;
    });

    const sum = matchingSales.reduce((acc, s) => acc + (Number(s.amount) || 0), 0);
    return { matchingSales, sum };
  }, [reconciledScopedSales, filters.period, dayOfMonth]);

  const customerMtdTotal = useMemo(
    () => scopedCustomers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0),
    [scopedCustomers],
  );

  // Use reconciled dated orders as authoritative MTD whenever dated sales/invoices exist,
  // preventing stale cached customers.sales_this_month from leaking last month into a new month.
  const hasAnyDatedOrders = sales.length > 0 || invoices.length > 0;
  const authoritativeSales = useMemo(() => {
    if (filters.period === 'this-month') {
      return hasAnyDatedOrders ? periodLedgerStats.sum : customerMtdTotal;
    }
    return periodLedgerStats.sum;
  }, [filters.period, hasAnyDatedOrders, customerMtdTotal, periodLedgerStats.sum]);

  const monthlyTarget = userSettings?.monthlyRevenueTarget || 5000000;
  const fullPortfolioBaseline = useMemo(
    () => customers.reduce((sum, c) => sum + (Number(c.avg6MoSales) || 0), 0),
    [customers],
  );
  const scopedBaseline = useMemo(
    () => scopedCustomers.reduce((sum, c) => sum + (Number(c.avg6MoSales) || 0), 0),
    [scopedCustomers],
  );
  const scopedMonthlyTarget = useMemo(() => {
    if (filters.owner !== 'all' && filters.owner !== 'unassigned' && execQuotas[filters.owner]) {
      return execQuotas[filters.owner];
    }
    if (filters.territory === 'all' && filters.division === 'all' && filters.owner === 'all') return monthlyTarget;
    if (fullPortfolioBaseline > 0) {
      return Math.round(monthlyTarget * (scopedBaseline / fullPortfolioBaseline));
    }
    return customers.length > 0 ? Math.round(monthlyTarget * (scopedCustomers.length / customers.length)) : monthlyTarget;
  }, [
    filters.territory,
    filters.division,
    filters.owner,
    execQuotas,
    monthlyTarget,
    fullPortfolioBaseline,
    scopedBaseline,
    customers.length,
    scopedCustomers.length,
  ]);

  const scopeLabel =
    filters.territory === 'all' && filters.division === 'all' && filters.owner === 'all'
      ? 'All territories'
      : [
          filters.territory !== 'all' ? filters.territory : null,
          filters.division !== 'all' ? filters.division : null,
          filters.owner === 'unassigned' ? 'Unassigned' : filters.owner !== 'all' ? filters.owner : null,
        ]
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

  // Weighted seasonality pacing curve (PCD replenishment + closing waves blended with historical ledger)
  const seasonalPacing = useMemo(
    () => computeSeasonalPacingTarget(reconciledScopedSales, scopedMonthlyTarget, cutoffEnd),
    [reconciledScopedSales, scopedMonthlyTarget, dayOfMonth],
  );
  const targetToDate = seasonalPacing.targetToDate;
  const currentMtdBilled = hasAnyDatedOrders ? periodLedgerStats.sum : customerMtdTotal;
  const remainingToTarget = Math.max(0, scopedMonthlyTarget - currentMtdBilled);
  const paceDivisorDays = remainingDaysAfterToday > 0 ? remainingDaysAfterToday : 1;
  const requiredDailyRunRate = remainingToTarget / paceDivisorDays;
  const remainingLabel =
    remainingDaysAfterToday > 0
      ? `${remainingDaysAfterToday} remaining ${remainingDaysAfterToday === 1 ? 'day' : 'days'} (${shortMonthName} ${dayOfMonth + 1}–${daysInMonth})`
      : `final day (${shortMonthName} ${daysInMonth})`;

  const territoryDivisionPartners: FranchisePartner[] = useMemo(() => {
    const todayMs = cutoffEnd.getTime();
    const todayStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate(), 0, 0, 0, 0);

    const invoicesByCustomer = new Map<string, Invoice[]>();
    invoices.forEach((inv) => {
      if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') return;
      const list = invoicesByCustomer.get(inv.customerId) || [];
      list.push(inv);
      invoicesByCustomer.set(inv.customerId, list);
    });

    const paymentsByCustomer = new Map<string, Payment[]>();
    allPayments.forEach((pay) => {
      if (pay.isSuperseded || pay.reconciliationSource === 'SUPERSEDED_BY_MARG') return;
      const list = paymentsByCustomer.get(pay.customerId) || [];
      list.push(pay);
      paymentsByCustomer.set(pay.customerId, list);
    });

    const nextTaskByCustomer = new Map<string, { dueDate: string; hasPastDueTask: boolean }>();
    tasks
      .filter((t) => !t.completed)
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
      .forEach((t) => {
        const d = new Date(t.dueDate);
        const isPastTask = !Number.isNaN(d.getTime()) && d < todayStart;
        const existing = nextTaskByCustomer.get(t.customerId);
        if (!existing) {
          nextTaskByCustomer.set(t.customerId, { dueDate: t.dueDate, hasPastDueTask: isPastTask });
        } else if (isPastTask && !existing.hasPastDueTask) {
          existing.hasPastDueTask = true;
        }
      });

    const salesByCustomer = new Map<string, Sale[]>();
    const territoryIds = new Set(territoryDivisionCustomers.map((c) => c.id));
    const reconciledTerritoryOrders = buildReconciledOrders(sales, invoices, territoryIds);
    const reconciledOrdersByCustomer = new Map<string, Sale[]>();
    reconciledTerritoryOrders.forEach((o) => {
      if (Number.isNaN(o.dateObj.getTime()) || o.dateObj > cutoffEnd) return;
      const list = reconciledOrdersByCustomer.get(o.customerId) || [];
      list.push({ id: o.id, customerId: o.customerId, amount: o.amount, date: o.date });
      reconciledOrdersByCustomer.set(o.customerId, list);
    });
    const currentMonthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0);
    const prevMonthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() - 1, 1, 0, 0, 0, 0);
    const prevMonthEnd = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 0, 23, 59, 59, 999);

    sales.forEach((s) => {
      const list = salesByCustomer.get(s.customerId) || [];
      list.push(s);
      salesByCustomer.set(s.customerId, list);
    });

    return territoryDivisionCustomers
      .map((c) => {
        const owner = extractOwnerTag(c.tags);
        const outstanding = Number(c.outstandingBalance) || 0;
        const custInvoices = (invoicesByCustomer.get(c.id) || [])
          .slice()
          .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

        let agedInvoiceSum = 0;
        let oldestOverdueInvoiceNo: string | undefined;
        let oldestOverdueDays: number | undefined;

        if (outstanding > 0) {
          // FIFO-deduct payments against oldest invoices before flagging overdue amounts
          const custPaysPool = (paymentsByCustomer.get(c.id) || []).reduce(
            (s, p) => s + Math.max(0, Number(p.amount) || 0),
            0,
          );
          let remPay = custPaysPool;
          for (const inv of custInvoices) {
            const invAmt = Math.max(0, Number(inv.totalAmount) || 0);
            const applied = Math.min(invAmt, remPay);
            remPay -= applied;
            const unpaidInvAmt = Math.max(0, invAmt - applied);
            if (unpaidInvAmt <= 1) continue;
            const invDate = parseLocalDate(inv.date);
            if (Number.isNaN(invDate.getTime())) continue;
            const ageDays = Math.floor((todayMs - invDate.getTime()) / (1000 * 60 * 60 * 24));
            if (ageDays >= 30) {
              agedInvoiceSum += unpaidInvAmt;
              if (!oldestOverdueInvoiceNo) {
                oldestOverdueInvoiceNo = inv.invoiceNo;
                oldestOverdueDays = ageDays;
              }
            }
          }
        }

        const custSales = reconciledOrdersByCustomer.get(c.id) || [];
        // Derive TRUE order recency & current-month MTD from reconciled dated orders (zero stale Dec->Jan leak!)
        let latestRealOrderDate: string | null = null;
        let latestRealOrderMs = -Infinity;
        let ledgerCurrentMtd = 0;
        let prevMonthBilled = 0;
        for (const s of custSales) {
          const amt = Number(s.amount) || 0;
          if (amt <= 0 || !s.date) continue;
          const sd = parseLocalDate(s.date);
          const ms = sd.getTime();
          if (Number.isNaN(ms)) continue;
          if (ms > latestRealOrderMs) {
            latestRealOrderMs = ms;
            latestRealOrderDate = s.date;
          }
          if (sd >= currentMonthStart && sd <= cutoffEnd) ledgerCurrentMtd += amt;
          if (sd >= prevMonthStart && sd <= prevMonthEnd) prevMonthBilled += amt;
        }
        for (const inv of custInvoices) {
          if ((Number(inv.totalAmount) || 0) <= 0 || !inv.date) continue;
          const ms = parseLocalDate(inv.date).getTime();
          if (!Number.isNaN(ms) && ms > latestRealOrderMs) {
            latestRealOrderMs = ms;
            latestRealOrderDate = inv.date;
          }
        }
        const mtdResolved = resolvePartnerCurrentMtd({
          cachedSalesThisMonth: Number(c.salesThisMonth) || 0,
          cachedLastOrderDate: c.lastOrderDate,
          reconciledOrdersCount: custSales.length,
          ledgerCurrentMtd,
          monthStart: currentMonthStart,
          cutoffEnd,
        });
        const billedThisMonth = mtdResolved.billedThisMonth;
        const computedRecencyDays = latestRealOrderDate
          ? computeDaysSinceOrderDate(latestRealOrderDate, cutoffEnd)
          : billedThisMonth > 0
            ? (c.daysSinceLastOrder ?? null)
            : null;
        const customerForTrajectory: Customer = {
          ...c,
          salesThisMonth: billedThisMonth,
          daysSinceLastOrder: computedRecencyDays,
        };

        const overdueAmount =
          outstanding <= 0
            ? 0
            : agedInvoiceSum > 0
              ? Math.min(outstanding, Math.round(agedInvoiceSum))
              : custInvoices.length === 0 && ((computedRecencyDays !== null && computedRecencyDays >= 30) || c.flag === 'Red')
                ? outstanding
                : 0;

        const traj = computePartnerTrajectory(customerForTrajectory, custSales, cutoffEnd, tierThresholds);
        const avg6MoSales = Number(c.avg6MoSales) || 0;
        const monthlyTrajectory: PartnerMonthlyPoint[] = traj.monthlyTrajectory6m.map((m) => ({
          label: m.label,
          amount: m.amount,
          isPartial: m.isPartial,
        }));
        const isSilentChurnRisk = isPartnerSilentChurnRisk({
          tier: c.tier,
          cohort: traj.cohort,
          daysSinceLastOrder: computedRecencyDays,
          rolling3mAvg: traj.rolling3mAvg,
          avg6MoSales,
          hasAnyDatedOrder: latestRealOrderDate !== null,
        });

        const hasCreditHold =
          c.flag === 'Red' || (c.tags || []).some((t) => String(t ?? '').toLowerCase().includes('credit hold'));
        const taskInfo = nextTaskByCustomer.get(c.id);
        const hasLateCallback = Boolean(taskInfo?.hasPastDueTask);
        const isPastDue = overdueAmount > 0 || hasLateCallback;
        const needsAction =
          overdueAmount > 0 ||
          hasCreditHold ||
          Boolean(taskInfo) ||
          !owner ||
          isSilentChurnRisk ||
          (billedThisMonth <= 0 && computedRecencyDays !== null && computedRecencyDays >= 30);

        const cls = classifyCustomerAccount(customerForTrajectory, overdueAmount, owner, traj.cohort, isSilentChurnRisk);

        return {
          id: c.id,
          name: c.firmName || c.name,
          contactName: c.personName || c.name,
          tier: c.tier || null,
          territory: c.state || 'Unknown',
          district: c.district,
          division: c.monopolyStatus || 'Non-Monopoly',
          billedThisMonth,
          prevMonthBilled: Math.round(prevMonthBilled),
          staleCachedMtdAmount: mtdResolved.staleCachedDiffers ? Number(c.salesThisMonth) || 0 : undefined,
          lastOrderMonthLabel: formatShortMonthYear(latestRealOrderDate),
          avg6MoSales,
          daysSinceLastOrder: computedRecencyDays,
          lastOrderDate: latestRealOrderDate,
          overdueAmount,
          oldestOverdueInvoiceNo,
          oldestOverdueDays,
          outstanding,
          status: cls.status,
          needsAction,
          isPastDue,
          hasLateCallback,
          isSilentChurnRisk,
          momDeltaPct: traj.applesToApplesMomPct,
          monthlyTrajectory,
          rolling3mAvg: traj.rolling3mAvg,
          avgReorderCycleDays: traj.avgReorderCycleDays,
          reorderCycleRatio: traj.reorderCycleRatio,
          cohort: traj.cohort,
          rolling90dRevenue: traj.rolling90dRevenue,
          recommendedTier: traj.recommendedTier,
          tierDelta: traj.tierDelta,
          owner,
          nextDueDate: taskInfo?.dueDate || null,
          hasCreditHold,
          phone: c.contact,
          email: c.email,
          nextAction: {
            type: cls.actionType,
            label: cls.actionLabel,
          },
        };
      })
      .sort((a, b) => b.overdueAmount - a.overdueAmount || b.outstanding - a.outstanding);
  }, [territoryDivisionCustomers, invoices, allPayments, tasks, sales, dayOfMonth, tierThresholds]);

  const dlFlagByPartnerId = useMemo(() => {
    const todayStartMs = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate()).getTime();
    const map = new Map<string, 'expired' | 'expiring' | 'valid'>();
    customers.forEach((c) => {
      const meta = extractPartnerMeta(c);
      const dates = [meta.dl20bExpiry, meta.dl21bExpiry, meta.dlExpiryDate]
        .filter(Boolean)
        .map((iso) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).getTime())
        .filter((ms) => !Number.isNaN(ms));
      const tagsLower = (c.tags || []).map((t) => String(t ?? '').trim().toLowerCase());
      const hasHold = tagsLower.some((t) => t === 'dl hold' || t === 'compliance hold');
      if (dates.length === 0) {
        map.set(c.id, hasHold ? 'expired' : 'valid');
        return;
      }
      const minDays = Math.min(...dates.map((ms) => Math.ceil((ms - todayStartMs) / 86_400_000)));
      if (hasHold || minDays < 0) map.set(c.id, 'expired');
      else if (minDays <= 60) map.set(c.id, 'expiring');
      else map.set(c.id, 'valid');
    });
    return map;
  }, [customers, dayOfMonth]);

  const allPartners: FranchisePartner[] = useMemo(() => {
    return territoryDivisionPartners.filter((p) => {
      if (filters.owner === 'unassigned' && p.owner) return false;
      if (filters.owner !== 'all' && filters.owner !== 'unassigned' && p.owner !== filters.owner) return false;
      if (filters.tier !== 'all' && (p.tier || 'Bronze') !== filters.tier) return false;
      if (filters.cohort !== 'all' && p.cohort !== filters.cohort) return false;
      if (filters.paymentHealth === 'overdue' && p.overdueAmount <= 0) return false;
      if (filters.paymentHealth === 'credit-hold' && !p.hasCreditHold) return false;
      if (filters.paymentHealth === 'clear' && (p.overdueAmount > 0 || p.hasCreditHold)) return false;
      if (filters.dlStatus !== 'all') {
        const dl = dlFlagByPartnerId.get(p.id) || 'valid';
        if (filters.dlStatus === 'alert' && dl === 'valid') return false;
        if (filters.dlStatus === 'expired' && dl !== 'expired') return false;
        if (filters.dlStatus === 'expiring' && dl !== 'expiring') return false;
      }
      return true;
    });
  }, [territoryDivisionPartners, filters.owner, filters.tier, filters.cohort, filters.paymentHealth, filters.dlStatus, dlFlagByPartnerId]);

  const complianceAndTatMetrics = useMemo(() => {
    const todayStartMs = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate()).getTime();
    let chequeReturnAccounts = 0;
    let chequeReturnTotal = 0;
    let creditLimitTotal = 0;
    let missingGstCount = 0;
    let monopolyExpiringCount = 0;

    scopedCustomers.forEach((c) => {
      const meta = extractPartnerMeta(c);
      const returns = Number(c.chequeReturnCount ?? meta.chequeReturnCount) || 0;
      if (returns > 0) {
        chequeReturnAccounts += 1;
        chequeReturnTotal += returns;
      }
      const limit = Number(meta.creditLimitOverride) || 0;
      if (limit > 0) creditLimitTotal += limit;
      if (!meta.gstin || !meta.gstin.trim()) missingGstCount += 1;
      if (c.monopolyStatus === 'Monopoly' && meta.monopolyExpiryDate) {
        const expMs = new Date(meta.monopolyExpiryDate).getTime();
        if (!Number.isNaN(expMs)) {
          const daysLeft = Math.ceil((expMs - todayStartMs) / 86_400_000);
          if (daysLeft <= 60) monopolyExpiringCount += 1;
        }
      }
    });

    const totalAr = scopedCustomers.reduce((s, c) => s + Math.max(0, Number(c.outstandingBalance) || 0), 0);
    const creditLimitUsedPct = creditLimitTotal > 0 ? Math.round((totalAr / creditLimitTotal) * 100) : null;

    // Order-to-Dispatch TAT from invoices with valid dispatchDate
    const tatDays: number[] = [];
    invoices.forEach((inv) => {
      if (!scopedCustomerIds.has(inv.customerId) || !inv.dispatchDate || !inv.date) return;
      const d1 = parseLocalDate(inv.date).getTime();
      const d2 = parseLocalDate(inv.dispatchDate).getTime();
      if (!Number.isNaN(d1) && !Number.isNaN(d2) && d2 >= d1) {
        const diff = Math.round((d2 - d1) / 86_400_000);
        if (diff <= 60) tatDays.push(diff);
      }
    });
    const avgDispatchTatDays =
      tatDays.length > 0 ? Math.round((tatDays.reduce((a, b) => a + b, 0) / tatDays.length) * 10) / 10 : null;

    return {
      chequeReturnAccounts,
      chequeReturnTotal,
      creditLimitTotal: Math.round(creditLimitTotal),
      creditLimitUsedPct,
      missingGstCount,
      monopolyExpiringCount,
      avgDispatchTatDays,
      dispatchedInvoiceCount: tatDays.length,
    };
  }, [scopedCustomers, invoices, scopedCustomerIds, dayOfMonth]);

  const totalOverdueAmount = useMemo(
    () => allPartners.reduce((sum, p) => sum + p.overdueAmount, 0),
    [allPartners],
  );
  const totalOutstandingAmount = useMemo(
    () => allPartners.reduce((sum, p) => sum + p.outstanding, 0),
    [allPartners],
  );

  // Feed TRUE derived recency into FIFO aging so KPI Card 4, Aging tab & Portfolio Ledger agree to the rupee!
  const scopedCustomersWithTrueRecency = useMemo(() => {
    const recencyMap = new Map(allPartners.map((p) => [p.id, p.daysSinceLastOrder]));
    return scopedCustomers.map((c) =>
      recencyMap.has(c.id) ? { ...c, daysSinceLastOrder: recencyMap.get(c.id) ?? null } : c,
    );
  }, [scopedCustomers, allPartners]);

  const receivablesAging = useMemo(
    () =>
      computeReceivablesAgingBuckets({
        scopedCustomers: scopedCustomersWithTrueRecency,
        invoices,
        payments: scopedPayments,
        cutoffEnd,
      }),
    [scopedCustomersWithTrueRecency, invoices, scopedPayments, dayOfMonth],
  );

  const divisionRevenueMix = useMemo(
    () =>
      computeDivisionRevenueMix({
        scopedCustomers,
        periodMatchingSales: periodLedgerStats.matchingSales,
        invoices,
        products,
        period: filters.period,
        totalRevenue: authoritativeSales,
      }),
    [scopedCustomers, periodLedgerStats.matchingSales, invoices, products, filters.period, authoritativeSales],
  );

  const billedSparkline = useMemo(
    () =>
      computeBilledSalesSparkline({
        scopedSales: reconciledScopedSales,
        authoritativeCurrentMtd: currentMtdBilled,
        cutoffEnd,
        period: filters.period,
      }),
    [reconciledScopedSales, currentMtdBilled, dayOfMonth, filters.period],
  );

  const cumulativeSparkline = useMemo(
    () =>
      computeCumulativeMtdSparkline({
        dailySparkline: billedSparkline,
        targetToDate,
      }),
    [billedSparkline, targetToDate],
  );

  const topSkusBundle = useMemo(
    () =>
      computeTopSellingSkus({
        scopedCustomerIds,
        invoices,
        products,
        cutoffEnd,
        period: filters.period,
        includeSuperAdminMargin: isOwnerSuperAdmin && showSuperAdminMargin,
      }),
    [scopedCustomerIds, invoices, products, dayOfMonth, filters.period, isOwnerSuperAdmin, showSuperAdminMargin],
  );

  // Period-accurate Cash Collected, Payment Count, CEI %, DSO, True Active 90D & AOV
  const workingCapitalMetrics = useMemo(() => {
    const monthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0);
    const mtdPayments = scopedPayments.filter((p) => {
      const pd = parseLocalDate(p.date);
      return !Number.isNaN(pd.getTime()) && pd >= monthStart && pd <= cutoffEnd;
    });
    const cashCollectedMtd = mtdPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const collectionEfficiencyPct =
      currentMtdBilled > 0
        ? Math.min(200, Math.round((cashCollectedMtd / currentMtdBilled) * 100))
        : cashCollectedMtd > 0
          ? 100
          : null;

    // 90-day revenue velocity for DSO & Active 90D count
    const d90Start = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate() - 89, 0, 0, 0, 0);
    const sales90d = reconciledScopedSales.filter((s) => {
      const sd = parseLocalDate(s.date);
      return !Number.isNaN(sd.getTime()) && sd >= d90Start && sd <= cutoffEnd;
    });
    const rev90d = sales90d.reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const effective90dRev = rev90d > 0 ? rev90d : currentMtdBilled;
    const dsoDays =
      effective90dRev > 0 ? Math.round((totalOutstandingAmount / effective90dRev) * (rev90d > 0 ? 90 : dayOfMonth)) : null;

    const activePartners90d = allPartners.filter(
      (p) => p.rolling90dRevenue > 0 || p.billedThisMonth > 0,
    ).length;

    const mtdInvoiceCount = periodLedgerStats.matchingSales.length;
    const avgOrderValue =
      mtdInvoiceCount > 0
        ? Math.round(periodLedgerStats.sum / mtdInvoiceCount)
        : sales90d.length > 0
          ? Math.round(rev90d / sales90d.length)
          : 0;

    return {
      cashCollectedMtd,
      paymentCountMtd: mtdPayments.length,
      collectionEfficiencyPct,
      dsoDays,
      activePartners90d,
      mtdInvoiceCount,
      avgOrderValue,
    };
  }, [
    scopedPayments,
    scopedSales,
    currentMtdBilled,
    totalOutstandingAmount,
    allPartners,
    periodLedgerStats,
    dayOfMonth,
  ]);

  const partnerActivityDots = useMemo(() => {
    const mtdMap = new Map(allPartners.map((p) => [p.id, p.billedThisMonth]));
    const liveCustomers = scopedCustomers.map((c) =>
      mtdMap.has(c.id) ? { ...c, salesThisMonth: mtdMap.get(c.id) ?? 0 } : c,
    );
    return computePartnerActivityDots(liveCustomers);
  }, [scopedCustomers, allPartners]);

  const kpis: KpiMetric[] = useMemo(() => {
    const receivablesCount = allPartners.filter((p) => p.outstanding > 0).length;
    const overdueCount = allPartners.filter((p) => p.overdueAmount > 0).length;
    const activeCount = allPartners.filter((p) => p.billedThisMonth > 0).length;
    const targetPct = scopedMonthlyTarget > 0 ? (authoritativeSales / scopedMonthlyTarget) * 100 : 0;

    const ledgerNote =
      filters.period === 'this-month' &&
      customerMtdTotal > 0 &&
      Math.abs(periodLedgerStats.sum - customerMtdTotal) > 1
        ? `Customer MTD billing · Txn ledger: ${formatLakh(periodLedgerStats.sum)}`
        : `${reconciledScopedSales.length} reconciled bills through ${shortMonthName} ${dayOfMonth}`;

    return [
      {
        id: 'billed-sales',
        label: 'Billed sales',
        value: authoritativeSales,
        format: 'inr-lakh',
        periodScope: `${periodBadgeLabel} · ${scopeLabel}`,
        caption: ledgerNote,
        icon: 'sales',
        sparkline: billedSparkline,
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
        periodScope: `Through ${shortMonthName} ${dayOfMonth} · ${scopeLabel}`,
        caption: `${formatLakh(totalOverdueAmount)} overdue now (${overdueCount}/${receivablesCount} accts)`,
        icon: 'receivables',
        agingSegments: receivablesAging.kpiSegments,
      },
      {
        id: 'active-partners',
        label: 'Active partners',
        value: activeCount,
        total: scopedCustomers.length,
        format: 'fraction',
        periodScope: `${shortMonthName} 1–${dayOfMonth} · ${scopeLabel}`,
        caption: `${scopedCustomers.length - activeCount} partners with ₹0 billed MTD`,
        icon: 'partners',
        partnerDots: partnerActivityDots,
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
    dayOfMonth,
    totalOutstandingAmount,
    totalOverdueAmount,
    billedSparkline,
    receivablesAging.kpiSegments,
    partnerActivityDots,
  ]);

  // Index products bought per customer so global "Search accounts or products" actually matches products!
  const productNamesByCustomer = useMemo(() => {
    const map = new Map<string, string>();
    invoices.forEach((inv) => {
      const names = (inv.items || []).map((i) => i.productName).filter(Boolean).join(' ');
      if (names) {
        map.set(inv.customerId, `${map.get(inv.customerId) || ''} ${names}`.trim().toLowerCase());
      }
    });
    return map;
  }, [invoices]);

  const matchesSearch = (p: FranchisePartner, q: string) => {
    if (!q) return true;
    const prodText = productNamesByCustomer.get(p.id) || '';
    return [p.name, p.contactName, p.territory, p.district || '', p.owner || 'Unassigned', prodText].some((f) =>
      String(f ?? '').toLowerCase().includes(q),
    );
  };

  const searchedPartners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPartners.filter((p) => matchesSearch(p, q));
  }, [allPartners, searchQuery]);

  const zeroBilledSummary = useMemo(
    () => computeZeroBilledSummary(searchedPartners),
    [searchedPartners],
  );

  const worklistCounts: WorklistCounts = useMemo(() => {
    return {
      'needs-action': searchedPartners.filter((p) => p.needsAction).length,
      'my-work': searchedPartners.filter(
        (p) => Boolean(p.owner && currentUserName && p.owner.toLowerCase().includes(currentUserName)),
      ).length,
      unassigned: searchedPartners.filter((p) => !p.owner).length,
      'overdue-ar': searchedPartners.filter((p) => p.overdueAmount > 0).length,
      'past-due': searchedPartners.filter((p) => Boolean(p.hasLateCallback)).length,
      cooling: searchedPartners.filter((p) => p.isSilentChurnRisk).length,
      'zero-billed': searchedPartners.filter((p) => p.billedThisMonth <= 0).length,
      all: searchedPartners.length,
    };
  }, [searchedPartners, currentUserName]);

  const visiblePartners = useMemo(() => {
    const base = searchedPartners.filter((p) => {
      // P1 FIX: Use the exact same FIFO aging bucket assignment map as ReceivablesAgingCard!
      if (activeAgingBucket) {
        if (p.outstanding <= 0) return false;
        if (receivablesAging.bucketKeyByCustomerId[p.id] !== activeAgingBucket) return false;
      }
      if (worklistTab === 'needs-action') return p.needsAction;
      if (worklistTab === 'my-work')
        return Boolean(p.owner && currentUserName && p.owner.toLowerCase().includes(currentUserName));
      if (worklistTab === 'unassigned') return !p.owner;
      if (worklistTab === 'overdue-ar') return p.overdueAmount > 0;
      if (worklistTab === 'past-due') return Boolean(p.hasLateCallback);
      if (worklistTab === 'cooling') return p.isSilentChurnRisk;
      if (worklistTab === 'zero-billed') return matchesZeroBilledSegment(p, zeroBilledSegment);
      return true;
    });
    if (worklistTab === 'zero-billed') {
      return sortZeroBilledPartners(base, zeroBilledSort);
    }
    return base;
  }, [
    searchedPartners,
    worklistTab,
    zeroBilledSegment,
    zeroBilledSort,
    currentUserName,
    activeAgingBucket,
    receivablesAging.bucketKeyByCustomerId,
  ]);

  const attentionItems: AttentionItem[] = useMemo(() => {
    const customerById = new Map<string, Customer>();
    customers.forEach((c) => customerById.set(c.id, c));

    const openTasksByCustomer = new Map<string, Task[]>();
    tasks
      .filter((t) => !t.completed && scopedCustomerIds.has(t.customerId))
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
      .forEach((t) => {
        const list = openTasksByCustomer.get(t.customerId) || [];
        list.push(t);
        openTasksByCustomer.set(t.customerId, list);
      });

    const todayStartMs = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate()).getTime();
    const items: AttentionItem[] = [];

    for (const partner of allPartners) {
      const customer = customerById.get(partner.id);
      const partnerOpenTasks = openTasksByCustomer.get(partner.id) || [];
      const parsedTasks = partnerOpenTasks.map((raw) => ({ raw, meta: parseTaskMetadata(raw) }));

      const badges: AttentionBadge[] = [];
      const badgeSeen = new Set<string>();
      const pushBadge = (label: string, tone: AttentionTone) => {
        const key = label.toLowerCase();
        if (badgeSeen.has(key)) return;
        badgeSeen.add(key);
        badges.push({ label, tone });
      };

      const filterSet = new Set<AttentionFilterCategory>();

      // 1. Credit Hold & Overdue
      const hasPaymentTask = parsedTasks.some((pt) => pt.meta.taskType === 'Payment Collection');
      if (partner.hasCreditHold) {
        pushBadge('Credit Hold', 'critical');
        filterSet.add('credit-hold-overdue');
      }
      if (partner.overdueAmount > 0) {
        pushBadge('Overdue', 'critical');
        filterSet.add('credit-hold-overdue');
      }
      if (hasPaymentTask) {
        pushBadge('Payment Collection', 'critical');
        filterSet.add('credit-hold-overdue');
      }

      // 2. DL 20B/21B Expiry
      const meta = customer ? extractPartnerMeta(customer) : null;
      const dlDates = meta
        ? [meta.dl20bExpiry, meta.dl21bExpiry, meta.dlExpiryDate]
            .filter(Boolean)
            .map((iso) => {
              const normalized = iso.length === 10 ? `${iso}T00:00:00` : iso;
              return new Date(normalized).getTime();
            })
            .filter((ms) => !Number.isNaN(ms))
        : [];
      const minDlDays =
        dlDates.length > 0
          ? Math.min(...dlDates.map((ms) => Math.ceil((ms - todayStartMs) / (1000 * 60 * 60 * 24))))
          : null;
      const tagsLower = (customer?.tags || []).map((t) => String(t ?? '').trim().toLowerCase());
      const hasDlTag = tagsLower.some((t) => /(dl\s*expiry|dl\s*renewal|dl\s*hold|compliance\s*hold|drug\s*license|20b|21b)/i.test(t));
      const hasDlHoldTag = tagsLower.some((t) => t === 'dl hold' || t === 'compliance hold');
      const hasDlTask = parsedTasks.some(
        (pt) => pt.meta.taskType === 'DL 20B/21B Renewal' || /(dl|drug license|20b|21b|kyc)/i.test(pt.raw.task),
      );
      const dlExpired = hasDlHoldTag || (minDlDays !== null && minDlDays < 0);
      const dlExpiringSoon = minDlDays !== null && minDlDays >= 0 && minDlDays <= 60;
      const hasDlAlert = dlExpired || dlExpiringSoon || hasDlTag || hasDlTask;

      if (hasDlAlert) {
        pushBadge(dlExpired ? 'DL 20B/21B Expired' : 'DL 20B/21B Expiry', dlExpired ? 'critical' : 'warning');
        filterSet.add('dl-expiry');
      }

      // 3. Inactive Partners (distinguish never-ordered null from inactive >= 30d)
      const daysIdle = partner.daysSinceLastOrder;
      const isInactive =
        partner.isSilentChurnRisk ||
        (partner.billedThisMonth === 0 && daysIdle !== null && daysIdle >= 30) ||
        (daysIdle !== null && daysIdle >= 45);
      if (isInactive) {
        const inactiveLabel =
          daysIdle !== null && daysIdle >= 30
            ? `Inactive ${daysIdle}d`
            : partner.cohort === 'At-Risk' || partner.cohort === 'Slipping'
              ? partner.cohort
              : 'Inactive';
        const inactiveTone: AttentionTone =
          (daysIdle !== null && daysIdle >= 60) || partner.cohort === 'At-Risk' ? 'critical' : 'warning';
        pushBadge(inactiveLabel, inactiveTone);
        filterSet.add('inactive');
      }

      // 4. Renewal & Other Open Tasks
      const hasRenewalTask = parsedTasks.some(
        (pt) => pt.meta.taskType === 'Monopoly Target Review' || /(renewal|agreement|monopoly)/i.test(pt.raw.task),
      );
      if (hasRenewalTask || (partner.division === 'Monopoly' && daysIdle !== null && daysIdle >= 30)) {
        pushBadge('Renewal Due', 'warning');
      }

      const hasNewHandoverTask = parsedTasks.some((pt) =>
        /new partner onboarded|welcome call & first order setup/i.test(pt.raw.task),
      );
      const hasNewHandoverTag = tagsLower.some((t) => t.startsWith('newpartnerhandover:'));
      if (hasNewHandoverTask || hasNewHandoverTag) {
        pushBadge('New Partner Onboarded', 'info');
      }

      for (const pt of parsedTasks) {
        if (pt.meta.taskType === 'Payment Collection' || pt.meta.taskType === 'DL 20B/21B Renewal') continue;
        if (pt.meta.taskType === 'Monopoly Target Review') continue;
        if (/new partner onboarded|welcome call & first order setup/i.test(pt.raw.task)) continue;
        const isHighTask = pt.meta.priority === 'High' || getOverdueFollowUpDays(pt.raw.dueDate) > 0;
        pushBadge(pt.meta.taskType, isHighTask ? 'critical' : 'warning');
      }

      // 5. Unassigned Owner
      const isUnassigned = !partner.owner;
      if (isUnassigned) {
        pushBadge('Unassigned', 'warning');
        filterSet.add('unassigned');
      }

      if (badges.length === 0 && partnerOpenTasks.length === 0) {
        continue;
      }

      const taskIds = partnerOpenTasks.map((t) => t.id);
      const earliestDueDate = partnerOpenTasks[0]?.dueDate || partner.nextDueDate || null;
      const slaBreachDays = getOverdueFollowUpDays(earliestDueDate);
      const hasHighPriorityTask = parsedTasks.some((pt) => pt.meta.priority === 'High');

      // Build deterministic alert signature for Mark Resolved state
      const alertSignature = `${badges.map((b) => b.label).sort().join('|')}::${taskIds.slice().sort().join(',')}`;
      if (resolvedAttentionMap[partner.id] === alertSignature) {
        continue;
      }

      // Build concise consolidated detail text
      const detailParts: string[] = [];
      if (partner.hasCreditHold) {
        detailParts.push(
          `${formatLakh(partner.overdueAmount || partner.outstanding)} due · Dispatch blocked`,
        );
      } else if (partner.overdueAmount > 0) {
        detailParts.push(
          partner.oldestOverdueInvoiceNo
            ? `${formatLakh(partner.overdueAmount)} collectible · ${partner.oldestOverdueInvoiceNo} (${partner.oldestOverdueDays}d)`
            : `${formatLakh(partner.overdueAmount)} overdue receivable`,
        );
      }
      if (dlExpired) {
        detailParts.push(`DL 20B/21B expired (${Math.abs(minDlDays ?? 0)}d past)`);
      } else if (dlExpiringSoon && minDlDays !== null) {
        detailParts.push(`DL 20B/21B expires in ${minDlDays}d`);
      }
      if (isInactive && partner.daysSinceLastOrder !== null && partner.daysSinceLastOrder >= 30) {
        detailParts.push(formatOrderRecency(partner.daysSinceLastOrder, 'long'));
      } else if (partner.isSilentChurnRisk && partner.momDeltaPct !== null) {
        detailParts.push(`${partner.momDeltaPct}% MoM · 3M avg ${formatLakh(partner.rolling3mAvg)}/mo`);
      }
      if (hasNewHandoverTask || hasNewHandoverTag) {
        detailParts.push('Welcome Call & First Order Setup');
      }
      if (parsedTasks.length > 0) {
        const extraTasksNote = parsedTasks.length > 1 ? ` (+${parsedTasks.length - 1} more task)` : '';
        detailParts.push(`Task: ${parsedTasks[0].meta.title}${extraTasksNote}`);
      }
      if (detailParts.length === 0 && isUnassigned) {
        detailParts.push(
          `${partner.territory}${partner.district ? ` · ${partner.district}` : ''} · Needs executive owner`,
        );
      }

      const overallTone: AttentionTone =
        slaBreachDays > 0 ||
        partner.hasCreditHold ||
        partner.overdueAmount > 0 ||
        hasPaymentTask ||
        dlExpired ||
        partner.cohort === 'At-Risk' ||
        hasHighPriorityTask
          ? 'critical'
          : 'warning';

      const actionType =
        partner.hasCreditHold || partner.overdueAmount > 0 || hasPaymentTask
          ? 'open-overdue-invoices'
          : isUnassigned && partnerOpenTasks.length === 0 && !hasDlAlert && !isInactive
            ? 'assign-owner'
            : 'schedule-follow-up';

      const actionLabel =
        actionType === 'open-overdue-invoices'
          ? 'Open overdue invoices'
          : actionType === 'assign-owner'
            ? 'Assign owner'
            : partnerOpenTasks.length > 0
              ? 'Log follow-up'
              : 'Schedule follow-up';

      const priorityScore =
        (slaBreachDays > 0 ? 1000 + slaBreachDays * 10 : 0) +
        (partner.hasCreditHold ? 550 : 0) +
        (partner.overdueAmount > 0 ? 350 + Math.min(200, Math.round(partner.overdueAmount / 5000)) : 0) +
        (hasPaymentTask ? 180 : 0) +
        (dlExpired ? 420 : hasDlAlert ? 260 : 0) +
        (hasHighPriorityTask ? 160 : partnerOpenTasks.length > 0 ? 90 : 0) +
        (isInactive ? 140 + Math.min(80, partner.daysSinceLastOrder ?? 0) : 0) +
        (isUnassigned ? 45 : 0);

      const effectiveOwner =
        partner.owner || parsedTasks.find((pt) => pt.meta.assignedExecutive)?.meta.assignedExecutive || null;

      items.push({
        id: `partner-alert-${partner.id}`,
        partnerId: partner.id,
        partnerName: partner.name,
        territory: partner.territory,
        district: partner.district,
        category: badges[0]?.label || 'Action needed',
        title: partner.name,
        detail: detailParts.join(' · '),
        owner: effectiveOwner,
        dueDate: earliestDueDate,
        actionType,
        actionLabel,
        tone: overallTone,
        badgeLabel: badges[0]?.label || 'Alert',
        badges,
        filterCategories: Array.from(filterSet),
        taskIds,
        overdueAmount: partner.overdueAmount,
        daysSinceLastOrder: partner.daysSinceLastOrder,
        priorityScore,
        alertSignature,
      });
    }

    return items.sort((a, b) => (b.priorityScore ?? 0) - (a.priorityScore ?? 0));
  }, [allPartners, tasks, customers, scopedCustomerIds, cutoffEnd, resolvedAttentionMap]);

  const { executives, unassignedCount, unassignedOverdue } = useMemo(() => {
    const todayStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate(), 0, 0, 0, 0);
    const todayMs = cutoffEnd.getTime();
    const currentMonthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0);

    const invMap = new Map<string, Invoice[]>();
    invoices.forEach((inv) => {
      const list = invMap.get(inv.customerId) || [];
      list.push(inv);
      invMap.set(inv.customerId, list);
    });

    const collectedMtdByCustomer = new Map<string, number>();
    allPayments.forEach((pay) => {
      const pd = parseLocalDate(pay.date);
      if (Number.isNaN(pd.getTime()) || pd < currentMonthStart || pd > cutoffEnd) return;
      collectedMtdByCustomer.set(
        pay.customerId,
        (collectedMtdByCustomer.get(pay.customerId) ?? 0) + (Number(pay.amount) || 0),
      );
    });

    const salesStatsByCustomer = new Map<
      string,
      { mtdCount: number; mtdSum: number; totalCount: number; totalSum: number; firstSaleDate: Date | null }
    >();
    sales.forEach((s) => {
      const sd = parseLocalDate(s.date);
      if (Number.isNaN(sd.getTime()) || sd > cutoffEnd) return;
      const amt = Number(s.amount) || 0;
      const entry = salesStatsByCustomer.get(s.customerId) || {
        mtdCount: 0,
        mtdSum: 0,
        totalCount: 0,
        totalSum: 0,
        firstSaleDate: null,
      };
      entry.totalCount += 1;
      entry.totalSum += amt;
      if (sd >= currentMonthStart) {
        entry.mtdCount += 1;
        entry.mtdSum += amt;
      }
      if (!entry.firstSaleDate || sd < entry.firstSaleDate) {
        entry.firstSaleDate = sd;
      }
      salesStatsByCustomer.set(s.customerId, entry);
    });

    const ownerByCustomerId = new Map<string, string | null>();
    customers.forEach((c) => ownerByCustomerId.set(c.id, extractOwnerTag(c.tags)));

    const activityByExec = new Map<
      string,
      { callsLogged: number; connectedCalls: number; whatsappSent: number; quotesSent: number; emailsSent: number }
    >();
    const territoryDivisionIds = new Set(territoryDivisionCustomers.map((c) => c.id));
    remarks.forEach((r) => {
      if (!territoryDivisionIds.has(r.customerId)) return;
      const rd = new Date(r.timestamp);
      if (Number.isNaN(rd.getTime()) || rd < currentMonthStart || rd > cutoffEnd) return;
      const parsed = parseActivityRemark(r);
      const custOwner = ownerByCustomerId.get(r.customerId) ?? null;
      const execKey =
        parsed.execName && !/^(demo|accounts|regional)/i.test(parsed.execName)
          ? parsed.execName
          : custOwner ?? '__UNASSIGNED__';

      const act = activityByExec.get(execKey) || {
        callsLogged: 0,
        connectedCalls: 0,
        whatsappSent: 0,
        quotesSent: 0,
        emailsSent: 0,
      };
      if (parsed.channel === 'Call') {
        act.callsLogged += 1;
        if (parsed.isConnectedCall) act.connectedCalls += 1;
      } else if (parsed.channel === 'WhatsApp') {
        act.whatsappSent += 1;
      } else if (parsed.channel === 'Email') {
        act.emailsSent += 1;
      }
      if (parsed.isQuote) act.quotesSent += 1;
      activityByExec.set(execKey, act);
    });

    const breachedCustomers = new Set<string>();
    tasks.forEach((t) => {
      if (t.completed) return;
      const d = new Date(t.dueDate);
      if (!Number.isNaN(d.getTime()) && d < todayStart) breachedCustomers.add(t.customerId);
    });

    const groups = new Map<
      string,
      {
        isUnassigned: boolean;
        accountCount: number;
        activeAccountCount: number;
        billedMtd: number;
        baselineSum: number;
        collectedMtd: number;
        overdueReceivables: number;
        mtdOrderCount: number;
        mtdOrderSum: number;
        allOrderCount: number;
        allOrderSum: number;
        newPartnersClosed: number;
        breachedFollowUps: number;
      }
    >();

    let totalBaselineInScope = 0;
    territoryDivisionCustomers.forEach((c) => {
      totalBaselineInScope += Number(c.avg6MoSales) || 0;
    });

    const scopeTarget =
      filters.territory === 'all' && filters.division === 'all'
        ? monthlyTarget
        : fullPortfolioBaseline > 0
          ? Math.round(monthlyTarget * (totalBaselineInScope / fullPortfolioBaseline))
          : monthlyTarget;

    territoryDivisionCustomers.forEach((c) => {
      const owner = extractOwnerTag(c.tags);
      const key = owner ?? '__UNASSIGNED__';
      const entry = groups.get(key) || {
        isUnassigned: !owner,
        accountCount: 0,
        activeAccountCount: 0,
        billedMtd: 0,
        baselineSum: 0,
        collectedMtd: 0,
        overdueReceivables: 0,
        mtdOrderCount: 0,
        mtdOrderSum: 0,
        allOrderCount: 0,
        allOrderSum: 0,
        newPartnersClosed: 0,
        breachedFollowUps: 0,
      };
      const billed = Number(c.salesThisMonth) || 0;
      const outstanding = Number(c.outstandingBalance) || 0;
      let agedSum = 0;
      if (outstanding > 0) {
        for (const inv of invMap.get(c.id) || []) {
          const invDate = parseLocalDate(inv.date);
          if (!Number.isNaN(invDate.getTime()) && Math.floor((todayMs - invDate.getTime()) / (1000 * 60 * 60 * 24)) >= 30) {
            agedSum += Number(inv.totalAmount) || 0;
          }
        }
      }
      const overdue =
        outstanding <= 0
          ? 0
          : agedSum > 0
            ? Math.min(outstanding, agedSum)
            : (c.daysSinceLastOrder !== null && c.daysSinceLastOrder >= 30) || c.flag === 'Red'
              ? outstanding
              : 0;

      const sStats = salesStatsByCustomer.get(c.id);
      const collected = collectedMtdByCustomer.get(c.id) ?? 0;

      entry.accountCount += 1;
      if (billed > 0) entry.activeAccountCount += 1;
      entry.billedMtd += billed;
      entry.baselineSum += Number(c.avg6MoSales) || 0;
      entry.collectedMtd += collected;
      entry.overdueReceivables += overdue;
      if (sStats) {
        entry.mtdOrderCount += sStats.mtdCount;
        entry.mtdOrderSum += sStats.mtdSum;
        entry.allOrderCount += sStats.totalCount;
        entry.allOrderSum += sStats.totalSum;
        if (sStats.firstSaleDate && sStats.firstSaleDate >= currentMonthStart && billed > 0) {
          entry.newPartnersClosed += 1;
        }
      }
      if (breachedCustomers.has(c.id)) entry.breachedFollowUps += 1;
      groups.set(key, entry);
    });

    let unassignedCnt = 0;
    let unassignedOvd = 0;
    const rows: ExecutivePerformance[] = [];
    const paceDivisor = Math.max(1, remainingDaysAfterToday);

    groups.forEach((g, key) => {
      if (g.isUnassigned) {
        unassignedCnt = g.accountCount;
        unassignedOvd = g.overdueReceivables;
      }
      const customQuota = !g.isUnassigned ? execQuotas[key] : undefined;
      const allocatedQuota =
        customQuota ??
        (totalBaselineInScope > 0
          ? Math.round(scopeTarget * (g.baselineSum / totalBaselineInScope))
          : territoryDivisionCustomers.length > 0
            ? Math.round(scopeTarget * (g.accountCount / territoryDivisionCustomers.length))
            : 0);

      const liveAct = opsPulse.activityTelemetryByOwner[String(key ?? '').toLowerCase()];
      const act =
        opsPulse.telemetrySource === 'activity_events' && liveAct
          ? liveAct
          : activityByExec.get(key) || {
              callsLogged: 0,
              connectedCalls: 0,
              whatsappSent: 0,
              quotesSent: 0,
              emailsSent: 0,
            };
      const collectionDenom = g.collectedMtd + g.overdueReceivables;
      const avgOrderValue =
        g.mtdOrderCount > 0
          ? Math.round(g.mtdOrderSum / g.mtdOrderCount)
          : g.allOrderCount > 0
            ? Math.round(g.allOrderSum / g.allOrderCount)
            : 0;

      rows.push({
        owner: g.isUnassigned ? 'Unassigned Pool' : key,
        role: g.isUnassigned ? 'Leakage Pool' : execRoles[key] ?? 'Inside Sales Exec',
        isUnassigned: g.isUnassigned,
        accountCount: g.accountCount,
        activeAccountCount: g.activeAccountCount,
        dormantAccountCount: Math.max(0, g.accountCount - g.activeAccountCount),
        billedMtd: g.billedMtd,
        quota: allocatedQuota,
        quotaSource: customQuota ? 'custom' : 'baseline-share',
        attainmentPct: allocatedQuota > 0 ? (g.billedMtd / allocatedQuota) * 100 : null,
        requiredDailyRunRate: Math.max(0, allocatedQuota - g.billedMtd) / paceDivisor,
        collectedMtd: g.collectedMtd,
        overdueReceivables: g.overdueReceivables,
        collectionRatioPct: collectionDenom > 0 ? Math.round((g.collectedMtd / collectionDenom) * 100) : null,
        callsLogged: act.callsLogged,
        connectedCalls: act.connectedCalls,
        connectRatePct: act.callsLogged > 0 ? Math.round((act.connectedCalls / act.callsLogged) * 100) : null,
        whatsappSent: act.whatsappSent,
        quotesSent: act.quotesSent,
        emailsSent: act.emailsSent,
        newPartnersClosed: g.newPartnersClosed,
        avgOrderValue,
        // P2 FIX: Never divide all repeat orders by quotes sent; cap strictly to new-partner conversions when quote tracking exists
        quoteWinRatePct:
          act.quotesSent > 0 && g.newPartnersClosed > 0
            ? Math.min(100, Math.round((g.newPartnersClosed / act.quotesSent) * 100))
            : null,
        breachedFollowUps: g.breachedFollowUps,
      });
    });

    rows.sort((a, b) => {
      if (a.isUnassigned && !b.isUnassigned) return 1;
      if (!a.isUnassigned && b.isUnassigned) return -1;
      return b.billedMtd - a.billedMtd;
    });

    return { executives: rows, unassignedCount: unassignedCnt, unassignedOverdue: unassignedOvd };
  }, [
    territoryDivisionCustomers,
    customers,
    invoices,
    allPayments,
    sales,
    remarks,
    tasks,
    execQuotas,
    execRoles,
    monthlyTarget,
    fullPortfolioBaseline,
    filters.territory,
    filters.division,
    dayOfMonth,
    remainingDaysAfterToday,
    opsPulse.activityTelemetryByOwner,
    opsPulse.telemetrySource,
  ]);

  const territoryCommandSummary = useMemo(
    () => computeTerritoryCommandData({ customers: scopedCustomers, scopeMode: 'all36' }),
    [scopedCustomers],
  );

  // Enrich territory matrix rows with Monopoly/Vacant district counts & MTD collection %
  const territories: TerritoryPerformance[] = useMemo(() => {
    const base = aggregateNormalizedTerritories(allPartners, scopedMonthlyTarget);
    const cmdByState = new Map(
      territoryCommandSummary.rows.map((r) => [String(r.state ?? '').toLowerCase(), r]),
    );
    const monthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0);
    const collectedByCust = new Map<string, number>();
    scopedPayments.forEach((p) => {
      const pd = parseLocalDate(p.date);
      if (!Number.isNaN(pd.getTime()) && pd >= monthStart && pd <= cutoffEnd) {
        collectedByCust.set(p.customerId, (collectedByCust.get(p.customerId) ?? 0) + (Number(p.amount) || 0));
      }
    });

    return base.map((t) => {
      const rawSet = new Set(t.rawTerritories ?? [t.state]);
      const statePartners = allPartners.filter((p) => rawSet.has(p.territory) || p.territory === t.state);
      const activeAccountCount = statePartners.filter((p) => p.billedThisMonth > 0).length;
      const collectedMtd = statePartners.reduce((s, p) => s + (collectedByCust.get(p.id) ?? 0), 0);
      const denom = collectedMtd + t.overdueReceivables;
      const stateKey = String(t.state ?? '').toLowerCase();
      const resolvedState = resolveMasterStateName(t.state);
      const cmd =
        cmdByState.get(stateKey) ||
        (resolvedState ? cmdByState.get(resolvedState.toLowerCase()) : undefined);
      const customTarget = stateQuotas[t.state];
      const hasCustom = Boolean(customTarget && customTarget > 0);
      const allocatedTarget = hasCustom ? customTarget : t.allocatedTarget;
      const targetPct = allocatedTarget && allocatedTarget > 0 ? (t.billed / allocatedTarget) * 100 : null;
      const gap = allocatedTarget !== null ? t.billed - allocatedTarget : null;
      return {
        ...t,
        allocatedTarget,
        quotaSource: hasCustom ? ('custom' as const) : allocatedTarget !== null ? ('baseline-share' as const) : ('none' as const),
        targetPct,
        gap,
        activeAccountCount,
        collectedMtd: Math.round(collectedMtd),
        collectionRatioPct: denom > 0 ? Math.round((collectedMtd / denom) * 100) : null,
        monopolyCount: cmd?.monopolyCount,
        nonMonopolyCount: cmd?.nonMonopolyCount,
        vacantCount: cmd?.vacantCount,
      };
    });
  }, [allPartners, scopedMonthlyTarget, territoryCommandSummary, scopedPayments, dayOfMonth, stateQuotas]);

  const vacantWithActiveLeadsCount = useMemo(() => {
    if (!opsPulse.growthBridge.available || opsPulse.growthBridge.activeLeadDistrictKeys.length === 0) return 0;
    const leadSet = new Set(opsPulse.growthBridge.activeLeadDistrictKeys);
    return territoryCommandSummary.vacantDistrictsList.filter((v) => {
      const s = String(v.state ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
      const d = String(v.district ?? '').trim().toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, ' ');
      return leadSet.has(`${s}::${d}`);
    }).length;
  }, [opsPulse.growthBridge, territoryCommandSummary]);

  const mtdSameDayComp = useMemo(
    () => buildMtdComparison(reconciledScopedSales, currentMtdBilled, cutoffEnd),
    [reconciledScopedSales, currentMtdBilled, dayOfMonth],
  );

  const eomRunRate = useMemo(
    () => computeEomRunRate(currentMtdBilled, dayOfMonth, daysInMonth),
    [currentMtdBilled, dayOfMonth, daysInMonth],
  );

  const buildSelectionTrendSeries = (
    selection: DashboardSelection | null,
    rangeOverride: TrendRange,
  ): SalesTrendSeries => {
    if (!selection) {
      return buildTrendSeries(
        reconciledScopedSales,
        scopedPayments,
        currentMtdBilled,
        scopedMonthlyTarget,
        cutoffEnd,
        rangeOverride,
        customStartDate,
        customEndDate,
        null,
      );
    }

    let entityCustomers: Customer[] = [];
    let entityTarget = 0;

    if (selection.type === 'executive') {
      entityCustomers = territoryDivisionCustomers.filter((c) => {
        const owner = extractOwnerTag(c.tags);
        return selection.id === 'unassigned' ? !owner : owner === selection.id;
      });
      const execObj = executives.find((e) => (e.isUnassigned ? 'unassigned' : e.owner) === selection.id);
      entityTarget = execObj?.quota ?? 0;
    } else if (selection.type === 'partner') {
      entityCustomers = scopedCustomers.filter((c) => c.id === selection.id);
      const partnerObj = allPartners.find((p) => p.id === selection.id);
      entityTarget = partnerObj
        ? partnerObj.rolling3mAvg > 0
          ? partnerObj.rolling3mAvg
          : partnerObj.avg6MoSales
        : 0;
    } else {
      const terrObj = territories.find((t) => t.state === selection.id);
      const rawSet = new Set(terrObj?.rawTerritories ?? [selection.id]);
      entityCustomers = scopedCustomers.filter((c) => rawSet.has(c.state || 'Unknown') || rawSet.has(c.state || ''));
      entityTarget = terrObj?.allocatedTarget ?? 0;
    }

    const entityIds = new Set(entityCustomers.map((c) => c.id));
    const entitySales: Sale[] = buildReconciledOrders(sales, invoices, entityIds)
      .filter((o) => !Number.isNaN(o.dateObj.getTime()) && o.dateObj <= cutoffEnd)
      .map((o) => ({ id: o.id, customerId: o.customerId, amount: o.amount, date: o.date }));
    const entityPayments = allPayments.filter((p) => {
      if (!entityIds.has(p.customerId)) return false;
      const pd = parseLocalDate(p.date);
      return !Number.isNaN(pd.getTime()) && pd <= cutoffEnd;
    });
    const entityMtd = entityCustomers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0);

    return buildTrendSeries(
      entitySales,
      entityPayments,
      entityMtd,
      entityTarget,
      cutoffEnd,
      rangeOverride,
      customStartDate,
      customEndDate,
      null,
    );
  };

  const activeTrendSeries = useMemo(
    () => buildSelectionTrendSeries(activeSelection, trendRange),
    [
      activeSelection,
      trendRange,
      reconciledScopedSales,
      scopedPayments,
      currentMtdBilled,
      scopedMonthlyTarget,
      dayOfMonth,
      customStartDate,
      customEndDate,
      territoryDivisionCustomers,
      scopedCustomers,
      sales,
      allPayments,
      executives,
      allPartners,
      territories,
    ],
  );

  const handleSelectEntityFromTrend = (selection: DashboardSelection | null) => {
    setActiveSelection(selection);
    if (selection?.type === 'executive') setMatrixViewMode('executive');
    else if (selection?.type === 'partner') setMatrixViewMode('partner');
    else if (selection?.type === 'territory') setMatrixViewMode('territory');
  };

  const handleOpenFullRecord = (selection: DashboardSelection | null) => {
    if (!selection) return;
    if (selection.type === 'partner') {
      setFullRecordTarget({ type: 'partner', id: selection.id });
    } else if (selection.type === 'executive') {
      setFullRecordTarget({ type: 'executive', owner: selection.id });
    } else if (selection.type === 'territory') {
      setSelectedTerritoryState(selection.id);
    }
  };

  const selectedPartner = allPartners.find((p) => p.id === selectedPartnerId) ?? null;
  const selectedPartnerInvoices = useMemo(
    () =>
      selectedPartnerId
        ? invoices
            .filter((i) => i.customerId === selectedPartnerId)
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        : [],
    [invoices, selectedPartnerId],
  );
  const selectedPartnerTasks = useMemo(
    () =>
      selectedPartnerId
        ? tasks
            .filter((t) => t.customerId === selectedPartnerId)
            .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
        : [],
    [tasks, selectedPartnerId],
  );

  const selectedTerritoryPartners = useMemo(() => {
    if (!selectedTerritoryState) return [];
    const terrObj = territories.find((t) => t.state === selectedTerritoryState);
    const rawSet = new Set(terrObj?.rawTerritories ?? [selectedTerritoryState]);
    return allPartners.filter((p) => rawSet.has(p.territory) || p.territory === selectedTerritoryState);
  }, [allPartners, selectedTerritoryState, territories]);

  const openPartnerSidePanel = (partnerId: string, section: DrawerSection = 'overview') => {
    setDrawerSection(section);
    setSelectedPartnerId(partnerId);
  };

  const handleOpenFullProfile = (partnerId: string, tab = 'overview') => {
    const fullCustomer = customers.find((c) => c.id === partnerId);
    if (fullCustomer) {
      setSelectedPartnerId(null);
      setSelectedTerritoryState(null);
      setDrilldownKpi(null);
      openDetailModal(fullCustomer, tab);
    }
  };

  const handlePartnerAction = (partner: FranchisePartner, action: PartnerActionType) => {
    if (action === 'open-overdue-invoices') {
      openPartnerSidePanel(partner.id, 'invoices');
    } else if (action === 'schedule-follow-up') {
      openPartnerSidePanel(partner.id, 'schedule');
    } else {
      openPartnerSidePanel(partner.id, 'assign');
    }
  };

  const handleAttentionAction = (item: AttentionItem) => {
    if (!item.partnerId) {
      if (item.filterStatus) setWorklistTab(item.filterStatus);
      return;
    }
    if (item.actionType === 'open-overdue-invoices') {
      openPartnerSidePanel(item.partnerId, 'invoices');
    } else if (item.actionType === 'schedule-follow-up') {
      openPartnerSidePanel(item.partnerId, 'schedule');
    } else {
      openPartnerSidePanel(item.partnerId, 'assign');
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

  const handleBulkAssignOwner = async (partnerIds: string[], ownerName: string) => {
    if (partnerIds.length === 0 || !ownerName) return;
    try {
      for (const id of partnerIds) {
        const customer = customers.find((c) => c.id === id);
        if (!customer) continue;
        const baseTags = (customer.tags || []).filter((t) => !t.toLowerCase().startsWith('owner:'));
        await updateCustomerTags(id, [...baseTags, `Owner:${ownerName}`]);
      }
      addToast(`Assigned ${ownerName} to ${partnerIds.length} partner${partnerIds.length === 1 ? '' : 's'}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to bulk assign partners', 'error');
      throw err;
    }
  };

  const handleToggleCreditHold = async (partnerId: string, hold: boolean) => {
    const customer = customers.find((c) => c.id === partnerId);
    if (!customer) return;
    const baseTags = (customer.tags || []).filter((t) => !t.toLowerCase().includes('credit hold'));
    const nextTags = hold ? [...baseTags, 'Credit Hold'] : baseTags;
    try {
      await updateCustomerFlag(partnerId, hold ? 'Red' : 'Green');
      await updateCustomerTags(partnerId, nextTags);
      addToast(hold ? `Placed credit hold on ${customer.firmName}` : `Lifted credit hold for ${customer.firmName}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update credit hold', 'error');
      throw err;
    }
  };

  const handleRecordPayment = async (
    partnerId: string,
    amount: number,
    paymentMode: string,
    referenceNo?: string,
  ) => {
    try {
      await addPaymentRecord({
        customerId: partnerId,
        amount,
        date: toLocalIsoDate(new Date()),
        paymentMode,
        referenceNo,
      });
      addToast(`Recorded payment of ${formatINR(amount)}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to record payment', 'error');
      throw err;
    }
  };

  const handleCreateTaskInline = async (
    partnerId: string,
    customerName: string,
    task: string,
    dueDate: string,
  ) => {
    try {
      await addTask({ customerId: partnerId, customerName, task, dueDate });
      addToast('Follow-up task scheduled', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to schedule task', 'error');
      throw err;
    }
  };

  const handleToggleTaskInline = async (taskId: string) => {
    try {
      await toggleTaskComplete(taskId);
      addToast('Follow-up status updated', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update task', 'error');
      throw err;
    }
  };

  const handleLaunchCallMode = (partnerId: string) => {
    navigate(`/call-mode?customerId=${encodeURIComponent(partnerId)}`);
  };

  const handleMarkAttentionResolved = async (item: AttentionItem) => {
    try {
      if (item.taskIds && item.taskIds.length > 0) {
        for (const taskId of item.taskIds) {
          await toggleTaskComplete(taskId);
        }
      }
      if (item.partnerId && item.alertSignature) {
        const nextMap = { ...resolvedAttentionMap, [item.partnerId]: item.alertSignature };
        setResolvedAttentionMap(nextMap);
        void persistResolvedAlert(item.partnerId, item.alertSignature, nextMap, user);
      }
      addToast(`Marked ${item.partnerName || item.title} as resolved`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to mark alert as resolved', 'error');
    }
  };

  const handleRestoreResolvedAttention = () => {
    setResolvedAttentionMap({});
    void clearAllResolvedAlerts();
    addToast('Restored resolved alerts to Action Queue', 'info');
  };

  const handleCreateClient = async (input: NewClientInput) => {
    const ownerName = input.owner.trim() || recommendOwnerForTerritory(input.territory, customers, availableOwners);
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
        tags: ownerName ? [`Owner:${ownerName}`] : [],
      });
      addToast(
        ownerName ? `${input.name} added & routed to ${ownerName}` : `${input.name} added successfully`,
        'success',
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to add client', 'error');
      throw err;
    }
  };

  const handleAutoRouteUnassigned = async () => {
    const unassigned = territoryDivisionCustomers.filter((c) => !extractOwnerTag(c.tags));
    if (unassigned.length === 0) return;
    if (availableOwners.length === 0) {
      addToast('No executive owners available yet for routing', 'error');
      return;
    }
    setIsRoutingUnassigned(true);
    try {
      const workingPool = customers.map((c) => ({ ...c, tags: [...(c.tags || [])] }));
      let routedCount = 0;
      for (const cust of unassigned) {
        const recommended = recommendOwnerForTerritory(cust.state, workingPool, availableOwners);
        if (!recommended) continue;
        const baseTags = (cust.tags || []).filter((t) => !t.toLowerCase().startsWith('owner:'));
        const nextTags = [...baseTags, `Owner:${recommended}`];
        await updateCustomerTags(cust.id, nextTags);
        const targetInPool = workingPool.find((w) => w.id === cust.id);
        if (targetInPool) targetInPool.tags = nextTags;
        routedCount += 1;
      }
      addToast(`Auto-routed ${routedCount} unassigned accounts by territory coverage`, 'success');
      if (filters.owner === 'unassigned') {
        setFilters((prev) => ({ ...prev, owner: 'all' }));
      }
      if (worklistTab === 'unassigned') {
        setWorklistTab('needs-action');
      }
    } catch (err: any) {
      addToast(err?.message || 'Failed to auto-route unassigned accounts', 'error');
    } finally {
      setIsRoutingUnassigned(false);
    }
  };

  const handleUpdateExecutiveQuota = (owner: string, quota: number | null) => {
    setExecQuotas((prev) => {
      const next = { ...prev };
      if (quota && quota > 0) next[owner] = quota;
      else delete next[owner];
      return next;
    });
    void persistExecutiveQuota(owner, quota, user?.id);
    addToast(
      quota ? `Updated monthly quota for ${owner} to ${formatLakh(quota)}` : `Reset ${owner} quota to baseline share`,
      'success',
    );
  };

  const handleUpdateStateQuota = (stateName: string, quota: number | null) => {
    const next = { ...stateQuotas };
    if (quota && quota > 0) next[stateName] = quota;
    else delete next[stateName];
    setStateQuotas(next);
    void persistStateQuota(stateName, quota, next, user?.id);
    addToast(
      quota ? `Set ${stateName} target to ${formatLakh(quota)}` : `Reset ${stateName} to baseline share`,
      'success',
    );
  };

  const handleUpdateCompanyTarget = async (nextTarget: number) => {
    try {
      const existingEnt = userSettings?.enterpriseSettings;
      const nextEnt = existingEnt
        ? {
            ...existingEnt,
            targets: {
              ...existingEnt.targets,
              monthlyRevenueTarget: nextTarget,
            },
          }
        : undefined;
      await updateSettings(nextTarget, nextEnt);
      addToast(`Updated company monthly target to ${formatLakh(nextTarget)}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update company monthly target', 'error');
    }
  };

  const isTerritoryOrDivisionFiltered =
    filters.territory !== 'all' || filters.district !== 'all' || filters.division !== 'all';
  const companyScopeTarget = useMemo(() => {
    if (!isTerritoryOrDivisionFiltered) return monthlyTarget;
    const baselineInScope = territoryDivisionCustomers.reduce((sum, c) => sum + (Number(c.avg6MoSales) || 0), 0);
    return fullPortfolioBaseline > 0 ? Math.round(monthlyTarget * (baselineInScope / fullPortfolioBaseline)) : monthlyTarget;
  }, [isTerritoryOrDivisionFiltered, monthlyTarget, territoryDivisionCustomers, fullPortfolioBaseline]);

  const applySavedViewPreset = (preset: string) => {
    setActivePreset(preset);
    const resetBase: DashboardFilters = {
      period: 'this-month',
      territory: 'all',
      district: 'all',
      division: 'all',
      owner: 'all',
      tier: 'all',
      cohort: 'all',
      paymentHealth: 'all',
      dlStatus: 'all',
    };
    if (preset === 'my-overdue') {
      setFilters({ ...resetBase, paymentHealth: 'overdue' });
      setLedgerTab('queue');
      setWorklistTab('overdue-ar');
      setRadarExternalTab('overdue-ar');
    } else if (preset === 'silent-churn') {
      setFilters({ ...resetBase, cohort: 'At-Risk' });
      setLedgerTab('queue');
      setWorklistTab('cooling');
      setRadarExternalTab('churn');
    } else if (preset === 'dl-expiring') {
      setFilters({ ...resetBase, dlStatus: 'alert' });
      setRadarExternalTab('dl-expiry');
    } else if (preset === 'zero-billed') {
      setFilters(resetBase);
      setLedgerTab('queue');
      setWorklistTab('zero-billed');
    } else {
      setFilters(resetBase);
      setWorklistTab('needs-action');
    }
  };

  const handleUpdateExecutiveRole = (owner: string, role: ExecutiveRole) => {
    setExecRoles((prev) => ({ ...prev, [owner]: role }));
    void persistExecutiveRole(owner, role, user?.id);
    addToast(`Updated ${owner} role to ${role}`, 'success');
  };

  const handleSaveTierThresholds = async () => {
    const { platinum90d, gold90d, silver90d } = tierDraft;
    if (!(platinum90d > gold90d && gold90d > silver90d && silver90d > 0)) {
      addToast('Ensure Platinum > Gold > Silver > 0', 'error');
      return;
    }
    setTierThresholds({ platinum90d, gold90d, silver90d });
    await persistTierThresholds({ platinum90d, gold90d, silver90d }, user?.id);
    setIsTierSettingsOpen(false);
    addToast('Updated 90-day dynamic tier thresholds', 'success');
  };

  const handleSyncSuggestedTiers = async () => {
    const mismatched = allPartners.filter((p) => p.tierDelta !== 'match');
    if (mismatched.length === 0) return;
    setIsSyncingTiers(true);
    try {
      for (const p of mismatched) {
        await updateCustomer(p.id, { tier: p.recommendedTier });
      }
      addToast(`Synced ${mismatched.length} partner tiers based on 90-day realized revenue`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to sync dynamic tiers', 'error');
    } finally {
      setIsSyncingTiers(false);
    }
  };

  const comparisonProfiles: PartnerComparisonData[] = useMemo(() => {
    if (compareDrawerPartnerIds.length < 2) return [];
    return compareDrawerPartnerIds
      .map((id) => {
        const cust = customers.find((c) => c.id === id);
        if (!cust) return null;
        const custSales = sales.filter((s) => s.customerId === id);
        const traj = computePartnerTrajectory(cust, custSales, cutoffEnd, tierThresholds);
        return buildPartnerComparisonProfile({
          customer: cust,
          owner: extractOwnerTag(cust.tags),
          trajectory: traj,
          invoices: invoices.filter((i) => i.customerId === id),
          payments: allPayments.filter((p) => p.customerId === id),
          products,
          remarks: remarks.filter((r) => r.customerId === id),
          includeSuperAdminMargin: isOwnerSuperAdmin && showSuperAdminMargin,
        });
      })
      .filter((x): x is PartnerComparisonData => x !== null);
  }, [compareDrawerPartnerIds, customers, sales, invoices, allPayments, products, remarks, dayOfMonth, tierThresholds, isOwnerSuperAdmin, showSuperAdminMargin]);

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
    return formatIstTime(lastSyncedAt);
  }, [lastSyncedAt]);

  const scrollToLedger = () => {
    const el = document.getElementById('cockpit-ledger');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleAgingBucketClick = (bucketKey: ReceivablesAgingBucket['key']) => {
    setActiveAgingBucket((prev) => (prev === bucketKey ? null : bucketKey));
    setLedgerTab('queue');
    setWorklistTab('all');
    scrollToLedger();
  };

  const activeFilterCount =
    (filters.territory !== 'all' ? 1 : 0) +
    (filters.district !== 'all' ? 1 : 0) +
    (filters.division !== 'all' ? 1 : 0) +
    (filters.owner !== 'all' ? 1 : 0) +
    (filters.tier !== 'all' ? 1 : 0) +
    (filters.cohort !== 'all' ? 1 : 0) +
    (filters.paymentHealth !== 'all' ? 1 : 0) +
    (filters.dlStatus !== 'all' ? 1 : 0);

  const prevMonthShort = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() - 1, 1).toLocaleDateString('en-US', { month: 'short' });
  const prevMonthFullLabel = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const currentMonthFullLabel = cutoffEnd.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const activePartnersCount = allPartners.filter((p) => p.billedThisMonth > 0).length;
  const overduePartnersCount = allPartners.filter((p) => p.overdueAmount > 0).length;
  const receivablesPartnersCount = allPartners.filter((p) => p.outstanding > 0).length;
  const silentChurnPartnersCount = allPartners.filter((p) => p.isSilentChurnRisk).length;
  const silentChurnRevenueAtRisk = Math.round(
    allPartners
      .filter((p) => p.isSilentChurnRisk)
      .reduce((s, p) => s + (p.rolling3mAvg > 0 ? p.rolling3mAvg : p.avg6MoSales), 0),
  );
  const dlAlertCount = attentionItems.filter((i) => i.filterCategories?.includes('dl-expiry')).length;

  const monthDrilldownRows = useMemo(() => {
    if (!selectedMonthBucket) return [];
    const targetLabel = selectedMonthBucket.trim().toLowerCase();
    const byCustomer = new Map<string, { id: string; name: string; territory: string; amount: number; count: number }>();
    scopedSales.forEach((s) => {
      const sd = parseLocalDate(s.date);
      if (Number.isNaN(sd.getTime())) return;
      const lbl = sd.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }).toLowerCase();
      if (lbl !== targetLabel) return;
      const cust = scopedCustomers.find((c) => c.id === s.customerId);
      const entry = byCustomer.get(s.customerId) || {
        id: s.customerId,
        name: cust?.firmName || 'Customer',
        territory: cust?.state || 'Unspecified',
        amount: 0,
        count: 0,
      };
      entry.amount += Number(s.amount) || 0;
      entry.count += 1;
      byCustomer.set(s.customerId, entry);
    });
    return Array.from(byCustomer.values()).sort((a, b) => b.amount - a.amount);
  }, [selectedMonthBucket, scopedSales, scopedCustomers]);

  const top5RevenueSharePct = useMemo(() => {
    const total = allPartners.reduce((s, p) => s + p.billedThisMonth, 0);
    if (total <= 0) return 0;
    const top5 = [...allPartners]
      .sort((a, b) => b.billedThisMonth - a.billedThisMonth)
      .slice(0, 5)
      .reduce((s, p) => s + p.billedThisMonth, 0);
    return Math.round((top5 / total) * 100);
  }, [allPartners]);

  const top5ArSharePct = useMemo(() => {
    if (totalOutstandingAmount <= 0) return 0;
    return receivablesAging.topDebtors.reduce((s, d) => s + d.shareOfTotalArPct, 0);
  }, [receivablesAging.topDebtors, totalOutstandingAmount]);

  // Role-isolated Sales Executive My Day Desk (strictly allocated parties + leads only!)
  const shouldShowExecDesk = !isAdminOrManager || Boolean(previewExecName);
  const effectiveExecName = (
    previewExecName ||
    userDisplayName ||
    currentUserName ||
    'Executive'
  ).trim();

  const matchesExecIdentity = (candidate: string | null | undefined, target: string): boolean => {
    const c = String(candidate ?? '').trim().toLowerCase();
    const t = target.trim().toLowerCase();
    if (!c || !t) return false;
    return c === t || c.includes(t) || t.includes(c);
  };

  if (shouldShowExecDesk && !loading) {
    const execPartners = territoryDivisionPartners.filter((p) =>
      matchesExecIdentity(p.owner, effectiveExecName) ||
      (!previewExecName && currentUserName && matchesExecIdentity(p.owner, currentUserName)),
    );
    const execPartnerIds = new Set(execPartners.map((p) => p.id));
    const monthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0);
    const execCollectedMtd = allPayments
      .filter((pay) => {
        if (!execPartnerIds.has(pay.customerId)) return false;
        const pd = parseLocalDate(pay.date);
        return !Number.isNaN(pd.getTime()) && pd >= monthStart && pd <= cutoffEnd;
      })
      .reduce((s, pay) => s + (Number(pay.amount) || 0), 0);

    const execRow = executives.find(
      (e) => !e.isUnassigned && (matchesExecIdentity(e.owner, effectiveExecName) || (!previewExecName && currentUserName && matchesExecIdentity(e.owner, currentUserName))),
    );
    const execLeads = founderSnapshot.openLeads.filter(
      (l) =>
        matchesExecIdentity(l.assignedTo, effectiveExecName) ||
        (!previewExecName && currentUserName && matchesExecIdentity(l.assignedTo, currentUserName)),
    );
    const execRateDecisions = founderSnapshot.myRateDecisions.filter(
      (r) =>
        matchesExecIdentity(r.requestedBy, effectiveExecName) ||
        (!previewExecName && currentUserName && matchesExecIdentity(r.requestedBy, currentUserName)),
    );
    const execDlCount = execPartners.filter((p) => {
      const flag = dlFlagByPartnerId.get(p.id);
      return flag === 'expired' || flag === 'expiring';
    }).length;
    const pulseEntry =
      founderSnapshot.teamPulseToday.byExec[effectiveExecName.toLowerCase()] ||
      founderSnapshot.teamPulseToday.byExec[currentUserName.toLowerCase()] ||
      { dials: 0, connected: 0, whatsapp: 0 };

    const execSalesList = sales.filter((s) => execPartnerIds.has(s.customerId));
    const execPaymentsList = allPayments.filter((pay) => execPartnerIds.has(pay.customerId));
    const execInvoicesList = invoices.filter((inv) => execPartnerIds.has(inv.customerId));
    const execCommitmentsList = (paymentCommitments || []).filter((pc) => execPartnerIds.has(pc.customerId));
    const canSeeLeadsOnDesk = workspaceAccess === 'both' || workspaceAccess === 'leads_acquisition';

    return (
      <>
        <ExecutiveMyDayDesk
          execDisplayName={effectiveExecName}
          isPreviewMode={Boolean(previewExecName && isOwnerSuperAdmin)}
          previewExitButton={
            previewExecName && isOwnerSuperAdmin ? (
              <button
                type="button"
                onClick={() => setPreviewExecName(null)}
                className="rounded-md bg-indigo-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
              >
                Exit Preview → Founder Control Tower
              </button>
            ) : undefined
          }
          partners={execPartners}
          execSales={execSalesList}
          execPayments={execPaymentsList}
          execInvoices={execInvoicesList}
          execCommitments={execCommitmentsList}
          allocatedLeads={execLeads}
          showLeadsSection={canSeeLeadsOnDesk && !previewExecName}
          incentiveSlabs={founderSnapshot.incentiveSlabs}
          myRateDecisions={execRateDecisions}
          personalQuota={execRow?.quota ?? execQuotas[effectiveExecName] ?? 0}
          collectedMtd={execCollectedMtd}
          callsToday={pulseEntry.dials}
          connectedToday={pulseEntry.connected}
          whatsappToday={pulseEntry.whatsapp || 0}
          dlAlertCount={execDlCount}
          resumeSessionName={callModeSession?.lastEntityName || null}
          lastRefreshedAt={lastSyncedAt || undefined}
          onResumeCallMode={() => navigate('/call-mode')}
          onRestartCallMode={() => {
            restartCallSession();
            navigate('/call-mode?start=1');
          }}
          onLaunchPartnerCall={handleLaunchCallMode}
          onOpenPartnerDrawer={(partnerId) => openPartnerSidePanel(partnerId, 'overview')}
          onOpenLeadsCallMode={() => navigate('/leads/call-mode')}
        />
        <PartnerDrawer
          partner={selectedPartner}
          initialSection={drawerSection}
          partnerInvoices={selectedPartnerInvoices}
          partnerTasks={selectedPartnerTasks}
          availableOwners={availableOwners}
          isDemoMode={isDemoMode}
          onClose={() => setSelectedPartnerId(null)}
          onAssignOwner={handleAssignOwner}
          onToggleCreditHold={handleToggleCreditHold}
          onRecordPayment={handleRecordPayment}
          onCreateTask={handleCreateTaskInline}
          onToggleTask={handleToggleTaskInline}
          onOpenFullProfile={(partner, tab) => handleOpenFullProfile(partner.id, tab)}
          onLogFollowUp={handleLogFollowUp}
        />
      </>
    );
  }

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3 rounded-2xl bg-[#F1F5F9] dark:bg-[#070D19] p-1 md:p-2 pb-24 -mx-1 md:-mx-2">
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
            {isOwnerSuperAdmin && (
              <button
                type="button"
                onClick={enterDemoMode}
                className="inline-flex items-center gap-1.5 rounded-md border border-warning-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                <FlaskConical className="size-3.5" />
                Load Demo Data
              </button>
            )}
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
            {isOwnerSuperAdmin && (
              <button
                type="button"
                onClick={enterDemoMode}
                className="inline-flex items-center gap-1.5 rounded-md border border-warning-border bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning hover:opacity-90 cursor-pointer"
              >
                <FlaskConical className="size-3.5" />
                Load Demo Data (Test Features)
              </button>
            )}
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

      {/* ZONE 1: Two-Tier Zero-Overlap Sticky Command Header (z-30 so charts never bleed over!) */}
      <header className="sticky top-0 z-30 flex flex-col rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 shadow-[0_2px_6px_rgba(15,23,42,0.05)] backdrop-blur-md">
        {/* Row 1: Title + Live/IST Status + Primary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
          {/* Left: Title + Role Badge + Live Status + Refresh */}
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                  {isOwnerSuperAdmin ? 'Founder Control Tower' : 'Team Performance Cockpit'}
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-[#0F1E3D]/8 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#0F1E3D] dark:bg-blue-500/20 dark:text-blue-300">
                  <ShieldCheck className="size-3" />
                  {isOwnerSuperAdmin ? 'Owner' : 'Manager'}
                </span>
              </div>
              <p className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>
                  {isDemoMode ? 'Demo' : 'Live'} · {scopedCustomers.length} accts
                  {lastRefreshedLabel ? ` · ${lastRefreshedLabel}` : ''}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={retryLoadData}
              title="Refresh live data"
              aria-label="Refresh live data"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Right: Owner / Manager Controls (NO Resume Call Mode, NO + Add Client!) */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative md:hidden">
              <button
                type="button"
                onClick={() => setIsFilterPopoverOpen((v) => !v)}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <Filter className="size-3.5" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-[#1E3A8A] px-1.5 text-[10px] font-bold text-white tabular-nums">
                    {activeFilterCount}
                  </span>
                )}
              </button>
              {isFilterPopoverOpen && (
                <div className="absolute right-0 top-9 z-40 w-64 space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-xl text-xs">
                  <div className="flex items-center justify-between border-b border-border pb-1.5">
                    <span className="font-bold text-foreground">Filter Dashboard</span>
                    <button type="button" onClick={() => setIsFilterPopoverOpen(false)} className="cursor-pointer">
                      <X className="size-3.5 text-muted-foreground" />
                    </button>
                  </div>
                  <select
                    value={filters.period}
                    onChange={(e) => setFilters({ ...filters, period: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-background px-2"
                  >
                    <option value="this-month">This month ({periodMonthLabel})</option>
                    <option value="last-30d">Last 30 days</option>
                    <option value="last-90d">Last 90 days</option>
                    <option value="all">All recorded sales</option>
                  </select>
                  <select
                    value={filters.territory}
                    onChange={(e) => setFilters({ ...filters, territory: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-background px-2"
                  >
                    {territoryOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <select
                    value={filters.division}
                    onChange={(e) => setFilters({ ...filters, division: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-background px-2"
                  >
                    {divisionOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <select
                    value={filters.owner}
                    onChange={(e) => setFilters({ ...filters, owner: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-background px-2"
                  >
                    {ownerOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              )}
            </div>

            {isOwnerSuperAdmin && availableOwners.length > 0 && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 px-2 h-[32px]">
                <Eye className="size-3.5 text-indigo-700 dark:text-indigo-300 shrink-0" />
                <select
                  aria-label="Preview dashboard as Sales Executive"
                  value={previewExecName || ''}
                  onChange={(e) => setPreviewExecName(e.target.value || null)}
                  className="bg-transparent text-[11.5px] font-semibold text-indigo-900 dark:text-indigo-200 focus:outline-none cursor-pointer max-w-[140px]"
                >
                  <option value="">View: Owner (All)</option>
                  {availableOwners.map((o) => (
                    <option key={o} value={o}>Preview as: {o}</option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              title="Open 1-page printable Boardroom PDF Snapshot"
              onClick={() => {
                const ok = openBoardroomPdfSnapshot({
                  scopeLabel,
                  periodMonthLabel,
                  generatedAt: new Date(),
                  billedMtd: currentMtdBilled,
                  target: scopedMonthlyTarget,
                  eomRunRate,
                  cashCollectedMtd: workingCapitalMetrics.cashCollectedMtd,
                  collectionEfficiencyPct: workingCapitalMetrics.collectionEfficiencyPct,
                  totalReceivables: totalOutstandingAmount,
                  overdue31Plus: receivablesAging.overdue31Plus,
                  dsoDays: workingCapitalMetrics.dsoDays,
                  dueIn7Days: receivablesAging.dueIn7Days,
                  activePartnersMtd: activePartnersCount,
                  activePartners90d: workingCapitalMetrics.activePartners90d,
                  totalPartners: scopedCustomers.length,
                  avgOrderValue: workingCapitalMetrics.avgOrderValue,
                  chequeReturnCount: complianceAndTatMetrics.chequeReturnAccounts,
                  missingGstCount: complianceAndTatMetrics.missingGstCount,
                  dlAlertCount,
                  monopolyExpiringCount: complianceAndTatMetrics.monopolyExpiringCount,
                  avgDispatchTatDays: complianceAndTatMetrics.avgDispatchTatDays,
                  territories,
                  executives,
                  topRiskPartners: allPartners.filter((p) => p.overdueAmount > 0 || p.isSilentChurnRisk),
                });
                if (!ok) addToast('Popup blocked — allow popups to print Boardroom PDF', 'error');
              }}
              className="hidden md:inline-flex h-[32px] shrink-0 items-center gap-1 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-3 text-xs font-semibold text-white shadow-xs cursor-pointer whitespace-nowrap"
            >
              <Printer className="size-3.5" />
              <span>Board PDF</span>
            </button>
          </div>
        </div>

        {/* Row 2: Dedicated Zero-Collision Filter Ribbon */}
        <div className="hidden md:flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 px-3.5 py-1.5 rounded-b-xl">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <div className="relative">
              <Calendar className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3 text-slate-500" />
              <select
                aria-label="Period"
                value={filters.period}
                onChange={(e) => setFilters({ ...filters, period: e.target.value })}
                className="h-[30px] appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-7 pr-6 text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer focus:border-[#1E3A8A] focus:outline-none"
              >
                <option value="this-month">This month ({shortMonthName})</option>
                <option value="last-30d">Last 30 days</option>
                <option value="last-90d">Last 90 days</option>
                <option value="all">All recorded</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 size-3 text-slate-400" />
            </div>

            <div className="relative">
              <select
                aria-label="Territory"
                value={filters.territory}
                onChange={(e) => setFilters({ ...filters, territory: e.target.value })}
                className="h-[30px] max-w-[176px] appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-2.5 pr-6 text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer focus:border-[#1E3A8A] focus:outline-none truncate"
              >
                {territoryOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 size-3 text-slate-400" />
            </div>

            <div className="relative">
              <select
                aria-label="Division"
                value={filters.division}
                onChange={(e) => setFilters({ ...filters, division: e.target.value })}
                className="h-[30px] appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-2.5 pr-6 text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer focus:border-[#1E3A8A] focus:outline-none"
              >
                {divisionOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 size-3 text-slate-400" />
            </div>

            <div className="relative">
              <select
                aria-label="Sales Executive"
                value={filters.owner}
                onChange={(e) => setFilters({ ...filters, owner: e.target.value })}
                className="h-[30px] max-w-[140px] appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-2.5 pr-6 text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer focus:border-[#1E3A8A] focus:outline-none truncate"
              >
                {ownerOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 size-3 text-slate-400" />
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setIsAdvancedFiltersOpen((v) => !v)}
                className="inline-flex h-[30px] items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                title="More filters & saved views"
              >
                <SlidersHorizontal className="size-3" />
                <span>More Filters</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-[#1E3A8A] px-1.5 text-[10px] font-bold text-white tabular-nums">
                    {activeFilterCount}
                  </span>
                )}
              </button>

              {isAdvancedFiltersOpen && (
                <div className="absolute left-0 top-9 z-50 w-80 space-y-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 shadow-xl text-xs">
                  <div className="flex items-center justify-between border-b border-border pb-2">
                    <span className="font-bold text-foreground inline-flex items-center gap-1.5">
                      <BookmarkCheck className="size-3.5 text-[#1E3A8A]" />
                      Advanced Filters
                    </span>
                    <button type="button" onClick={() => setIsAdvancedFiltersOpen(false)} className="cursor-pointer">
                      <X className="size-3.5 text-muted-foreground" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] font-semibold text-muted-foreground">District</span>
                      <select
                        value={filters.district}
                        onChange={(e) => setFilters({ ...filters, district: e.target.value })}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px]"
                      >
                        <option value="all">All Districts</option>
                        {districtOptions.map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] font-semibold text-muted-foreground">Tier</span>
                      <select
                        value={filters.tier}
                        onChange={(e) => setFilters({ ...filters, tier: e.target.value })}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px]"
                      >
                        <option value="all">All Tiers</option>
                        {['Platinum', 'Gold', 'Silver', 'Bronze', 'Dead'].map((tr) => <option key={tr} value={tr}>{tr}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] font-semibold text-muted-foreground">Cohort</span>
                      <select
                        value={filters.cohort}
                        onChange={(e) => setFilters({ ...filters, cohort: e.target.value })}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px]"
                      >
                        <option value="all">All Cohorts</option>
                        {['Scaling', 'Steady', 'Slipping', 'At-Risk'].map((ch) => <option key={ch} value={ch}>{ch}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] font-semibold text-muted-foreground">Payment Health</span>
                      <select
                        value={filters.paymentHealth}
                        onChange={(e) => setFilters({ ...filters, paymentHealth: e.target.value })}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px]"
                      >
                        <option value="all">All</option>
                        <option value="overdue">Overdue 31d+</option>
                        <option value="credit-hold">Credit Hold</option>
                        <option value="clear">Clear</option>
                      </select>
                    </label>
                    <label className="col-span-2 space-y-1">
                      <span className="text-[10px] font-semibold text-muted-foreground">DL 20B / 21B Compliance</span>
                      <select
                        value={filters.dlStatus}
                        onChange={(e) => setFilters({ ...filters, dlStatus: e.target.value })}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px]"
                      >
                        <option value="all">All Accounts</option>
                        <option value="alert">Any DL Alert (Expired / &le;60d)</option>
                        <option value="expired">Expired / On Hold</option>
                        <option value="expiring">Expiring in &le;60d</option>
                      </select>
                    </label>
                  </div>

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        applySavedViewPreset('default');
                        setIsAdvancedFiltersOpen(false);
                      }}
                      className="w-full h-7 rounded-md border border-border text-[11px] font-semibold text-muted-foreground hover:bg-muted cursor-pointer"
                    >
                      Clear All Filters
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 1-Click Quick Preset Pills */}
          <div className="hidden lg:flex items-center gap-1 shrink-0">
            {[
              { id: 'default', label: 'All' },
              { id: 'my-overdue', label: 'Overdue' },
              { id: 'silent-churn', label: 'Churn' },
              { id: 'dl-expiring', label: 'DL Alerts' },
              { id: 'zero-billed', label: '₹0 MTD' },
            ].map((pv) => (
              <button
                key={pv.id}
                type="button"
                onClick={() => applySavedViewPreset(pv.id)}
                className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activePreset === pv.id
                    ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                {pv.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          {/* ZONE 1B: Dismissible Executive Morning Brief */}
          <MorningBriefBar
            monthLabel={periodMonthLabel}
            billedMtd={currentMtdBilled}
            target={scopedMonthlyTarget}
            mtdDeltaPct={mtdSameDayComp.deltaPct}
            prevMonthLabel={`${prevMonthShort} pace`}
            revenueAtRisk={silentChurnRevenueAtRisk}
            silentChurnCount={silentChurnPartnersCount}
            overdueAmount={totalOverdueAmount}
            dlAlertCount={dlAlertCount}
            openProformasCount={opsPulse.proformaPipeline?.totalOpen ?? 0}
            openProformasValue={opsPulse.proformaPipeline?.openValue ?? 0}
            margSyncHoursAgo={opsPulse.margSyncHoursAgo}
            latestMargSyncAt={opsPulse.latestMargSyncAt}
            margSyncAvailable={opsPulse.margSyncAvailable}
            onJumpChurn={() => setRadarExternalTab('churn')}
            onJumpOverdue={() => setIntelligenceTab('aging')}
            onJumpDl={() => setRadarExternalTab('dl-expiry')}
            onJumpPipeline={() => setIntelligenceTab('ops')}
            onJumpMargSync={() => navigate('/marg-sync')}
          />

          {/* ZONE 1C: Founder Control Tower Signals (Approvals, Concentration Risk, Team Pulse, Stock/Expiry Vault) */}
          <OwnerExceptionBriefCard
            isOwnerSuperAdmin={isOwnerSuperAdmin}
            isDemoMode={isDemoMode}
            customers={customers}
            invoices={invoices}
            products={products}
            leads={founderSnapshot.openLeads}
            paymentCommitments={paymentCommitments || []}
            onOpenRedReceivables={() =>
              setFilters((prev) => ({ ...prev, paymentHealth: 'overdue' }))
            }
          />
          <FounderControlStrip
            snapshot={founderSnapshot}
            isSuperAdmin={isOwnerSuperAdmin}
            top5RevenueSharePct={top5RevenueSharePct}
            top5ArSharePct={top5ArSharePct}
            unassignedCount={unassignedCount}
            unassignedExposure={unassignedOverdue}
            onApproveRate={async (id) => {
              const ok = await decideRateApproval(id, 'Approved', user?.email?.split('@')[0] || 'Owner');
              addToast(ok ? 'Special rate request approved' : 'Failed to approve rate request', ok ? 'success' : 'error');
              if (ok) await refreshFounderSnapshot();
            }}
            onRejectRate={async (id) => {
              const ok = await decideRateApproval(id, 'Rejected', user?.email?.split('@')[0] || 'Owner');
              addToast(ok ? 'Special rate request rejected' : 'Failed to reject rate request', ok ? 'info' : 'error');
              if (ok) await refreshFounderSnapshot();
            }}
            onApproveProforma={async (id) => {
              const ok = await decideProformaApproval(id, 'Approved');
              addToast(ok ? 'Proforma approved' : 'Failed to approve proforma', ok ? 'success' : 'error');
              if (ok) await refreshFounderSnapshot();
            }}
            onRejectProforma={async (id) => {
              const ok = await decideProformaApproval(id, 'Draft');
              addToast(ok ? 'Proforma returned to Draft' : 'Failed to update proforma', ok ? 'info' : 'error');
              if (ok) await refreshFounderSnapshot();
            }}
            onNavigateActivity={() => navigate('/activity')}
            onNavigateAdminUsers={() => navigate('/admin')}
            onNavigatePurchase={() => navigate('/purchase')}
            onJumpUnassigned={() => {
              setLedgerTab('queue');
              setWorklistTab('unassigned');
              scrollToLedger();
            }}
          />

          {/* ZONE 2: Calm MNC-Grade 5-Tile Executive Pulse KPI Strip */}
          <ExecutivePulseKpis
            billedMtd={authoritativeSales}
            periodLabel={
              filters.period === 'this-month'
                ? 'Billed Sales (MTD)'
                : filters.period === 'last-30d'
                  ? 'Billed Sales (30D)'
                  : filters.period === 'last-90d'
                    ? 'Billed Sales (90D)'
                    : 'Billed Sales (All)'
            }
            periodInvoiceCount={workingCapitalMetrics.mtdInvoiceCount}
            eomRunRate={eomRunRate}
            mtdDeltaPct={mtdSameDayComp.deltaPct}
            prevMonthLabel={`${prevMonthShort} pace`}
            cumulativeSparkline={cumulativeSparkline}
            target={{
              periodLabel: `${periodMonthLabel} (${scopeLabel})`,
              cutoffLabel: `Through ${shortMonthName} ${dayOfMonth} (Day ${dayOfMonth} of ${daysInMonth})`,
              remainingLabel,
              badgeLabel: isDemoMode ? 'Demo goal' : 'Monthly goal',
              billed: currentMtdBilled,
              target: scopedMonthlyTarget,
              targetToDate,
              linearTargetToDate: seasonalPacing.linearTargetToDate,
              seasonalSharePct: seasonalPacing.seasonalSharePct,
              pacingModeLabel: seasonalPacing.pacingModeLabel,
              dayOfMonth,
              daysInMonth,
              remainingDaysAfterToday,
              requiredDailyRunRate,
              source: 'Target from Settings',
              note: seasonalPacing.note,
            }}
            cashCollectedMtd={workingCapitalMetrics.cashCollectedMtd}
            paymentCountMtd={workingCapitalMetrics.paymentCountMtd}
            collectionEfficiencyPct={workingCapitalMetrics.collectionEfficiencyPct}
            totalReceivables={totalOutstandingAmount}
            totalOverdue={totalOverdueAmount}
            overdueCount={overduePartnersCount}
            receivablesCount={receivablesPartnersCount}
            dsoDays={workingCapitalMetrics.dsoDays}
            dueIn7Days={receivablesAging.dueIn7Days}
            agingSegments={receivablesAging.kpiSegments}
            activePartnersMtd={activePartnersCount}
            activePartners90d={workingCapitalMetrics.activePartners90d}
            totalPartners={scopedCustomers.length}
            avgOrderValue={workingCapitalMetrics.avgOrderValue}
            zeroBilledCount={Math.max(0, scopedCustomers.length - activePartnersCount)}
            onInspectSales={() => setDrilldownKpi('billed-sales')}
            onInspectTarget={() => setDrilldownKpi('target-attainment')}
            onInspectCollections={() => setIntelligenceTab('aging')}
            onInspectReceivables={() => setIntelligenceTab('aging')}
            onInspectActivation={() => setDrilldownKpi('active-partners')}
            onClickZeroBilled={() => {
              setActiveAgingBucket(null);
              setLedgerTab('queue');
              setWorklistTab('zero-billed');
              scrollToLedger();
            }}
          />

          {/* ZONE 2B: Company & All-Executives Target vs. Achievement Command (+ Sales vs. Collections Combo/Bar/Line) */}
          <CompanyTargetsCommandCard
            customers={territoryDivisionCustomers}
            sales={sales}
            payments={allPayments}
            executives={executives}
            companyMonthlyTarget={companyScopeTarget}
            isScopeFiltered={isTerritoryOrDivisionFiltered}
            scopeLabel={isTerritoryOrDivisionFiltered ? scopeLabel : 'Whole Company'}
            canEditCompanyTarget={isOwnerSuperAdmin && !isTerritoryOrDivisionFiltered}
            onUpdateCompanyTarget={handleUpdateCompanyTarget}
            onUpdateExecutiveQuota={handleUpdateExecutiveQuota}
            onPreviewExecutive={isOwnerSuperAdmin ? (owner) => setPreviewExecName(owner) : undefined}
            onFilterOwner={(owner) => {
              setFilters((prev) => ({ ...prev, owner }));
              if (owner === 'unassigned') {
                setLedgerTab('queue');
                setWorklistTab('unassigned');
                scrollToLedger();
              }
            }}
          />

          {/* ZONE 3: Asymmetric Command Stage (67% Left / 33% Right — Clean z-0 Isolation) */}
          <div className="isolate z-0 grid grid-cols-1 gap-3.5 xl:grid-cols-12 items-stretch">
            {/* Left Canvas (8 cols): Unified 4-Tab Intelligence Canvas */}
            <div className="xl:col-span-8 flex flex-col rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden xl:min-h-[480px]">
              {/* Single-Row Header with Segmented Tabs */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2">
                <div role="tablist" aria-label="Intelligence Canvas" className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-[11px] font-semibold overflow-x-auto">
                  {(
                    [
                      { id: 'trajectory' as const, label: 'Revenue & Forecast' },
                      { id: 'aging' as const, label: 'Working Capital & AR' },
                      { id: 'mix' as const, label: 'Divisions, SKUs & Territory' },
                      { id: 'ops' as const, label: 'Pipeline & Sync' },
                    ]
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={intelligenceTab === t.id}
                      onClick={() => setIntelligenceTab(t.id)}
                      className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer whitespace-nowrap ${
                        intelligenceTab === t.id
                          ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {activeSelection && intelligenceTab === 'trajectory' && (
                  <button
                    type="button"
                    onClick={() => setActiveSelection(null)}
                    className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:bg-blue-100 cursor-pointer"
                  >
                    <X className="size-3" />
                    Reset to Overall Company
                  </button>
                )}
              </div>

              {/* Tab Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-4">
                {intelligenceTab === 'trajectory' && (
                  <SalesTrendCard
                    embedded
                    range={trendRange}
                    series={activeTrendSeries}
                    eomRunRate={eomRunRate}
                    customStartDate={customStartDate}
                    customEndDate={customEndDate}
                    activeSelection={activeSelection}
                    executives={executives}
                    partners={allPartners}
                    territories={territories}
                    onSelectEntity={handleSelectEntityFromTrend}
                    onViewFullRecord={() => handleOpenFullRecord(activeSelection)}
                    onInspectBucket={(bucketLabel) => {
                      if (activeTrendSeries.isMonthly) setSelectedMonthBucket(bucketLabel);
                    }}
                    onCustomDateChange={(start, end) => {
                      setCustomStartDate(start);
                      setCustomEndDate(end);
                    }}
                    onRangeChange={setTrendRange}
                  />
                )}

                {intelligenceTab === 'aging' && (
                  <ReceivablesAgingCard
                    embedded
                    buckets={receivablesAging.buckets}
                    totalOutstanding={receivablesAging.totalOutstanding}
                    overdue31Plus={receivablesAging.overdue31Plus}
                    dueIn7Days={receivablesAging.dueIn7Days}
                    dsoDays={workingCapitalMetrics.dsoDays}
                    collectionEfficiencyPct={workingCapitalMetrics.collectionEfficiencyPct}
                    weightedAvgAgeDays={receivablesAging.weightedAvgAgeDays}
                    chequeReturnAccounts={complianceAndTatMetrics.chequeReturnAccounts}
                    chequeReturnTotal={complianceAndTatMetrics.chequeReturnTotal}
                    creditLimitUsedPct={complianceAndTatMetrics.creditLimitUsedPct}
                    creditLimitTotal={complianceAndTatMetrics.creditLimitTotal}
                    topDebtors={receivablesAging.topDebtors}
                    scopeLabel={scopeLabel}
                    activeBucketKey={activeAgingBucket}
                    onBucketClick={handleAgingBucketClick}
                    onSelectDebtor={(partnerId) => openPartnerSidePanel(partnerId, 'invoices')}
                  />
                )}

                {intelligenceTab === 'mix' && (
                  <DivisionTerritoryMixTab
                    periodBadgeLabel={periodBadgeLabel}
                    totalRevenue={authoritativeSales}
                    divisionRevenueMix={divisionRevenueMix}
                    topSkus={topSkusBundle.topSkus}
                    avgSkusPerPartner={topSkusBundle.avgSkusPerPartner}
                    singleSkuPartnerCount={topSkusBundle.singleSkuPartnerCount}
                    territories={territories}
                    territoryCommandSummary={territoryCommandSummary}
                    growthBridge={opsPulse.growthBridge}
                    vacantWithActiveLeadsCount={vacantWithActiveLeadsCount}
                    activePartnersCount={activePartnersCount}
                    totalPartnersCount={scopedCustomers.length}
                    catalogSkuCount={products.length}
                    isSuperAdmin={isOwnerSuperAdmin}
                    showSuperAdminMargin={showSuperAdminMargin}
                    onToggleSuperAdminMargin={() => setShowSuperAdminMargin((v) => !v)}
                    onNavigateProducts={() => navigate('/products')}
                    onNavigateTerritoryAnalytics={(focus) =>
                      navigate(focus ? `/analytics?tab=territory&filter=${encodeURIComponent(focus)}` : '/analytics?tab=territory')
                    }
                    onNavigateLeads={() => navigate('/leads')}
                    onExportVacantCsv={() => {
                      exportVacantDistrictsMetaAdsCsv(territoryCommandSummary, 'all36');
                      addToast(`Exported ${territoryCommandSummary.vacantDistrictCount} vacant districts for Meta Ads.`, 'success');
                    }}
                  />
                )}

                {intelligenceTab === 'ops' && (
                  <OpsGrowthBridgeTab
                    opsPulse={opsPulse}
                    vacantWithActiveLeadsCount={vacantWithActiveLeadsCount}
                    missingGstCount={complianceAndTatMetrics.missingGstCount}
                    dlAlertCount={dlAlertCount}
                    monopolyExpiringCount={complianceAndTatMetrics.monopolyExpiringCount}
                    avgDispatchTatDays={complianceAndTatMetrics.avgDispatchTatDays}
                    dispatchedInvoiceCount={complianceAndTatMetrics.dispatchedInvoiceCount}
                    onNavigateMargSync={() => navigate('/marg-sync')}
                    onNavigateLeads={() => navigate('/leads')}
                    onNavigateProformas={() => navigate('/proforma')}
                    onNavigateActivity={() => navigate('/activity')}
                  />
                )}
              </div>
            </div>

            {/* Right Rail (4 cols): Unified Priority Action Radar */}
            <div className="xl:col-span-4 xl:h-[480px]">
              <PriorityActionRadar
                items={attentionItems}
                partners={allPartners}
                assignableOwners={assignableOwners}
                externalTab={radarExternalTab}
                onExternalTabHandled={() => setRadarExternalTab(null)}
                onViewAll={() => setIsActionQueueOpen(true)}
                onSelectPartner={(partnerId) => openPartnerSidePanel(partnerId, 'overview')}
                onItemAction={handleAttentionAction}
                onAssignOwner={handleAssignOwner}
                onMarkResolved={handleMarkAttentionResolved}
                onLaunchCallMode={handleLaunchCallMode}
              />
            </div>
          </div>

          {/* ZONE 4: Boxed Executive Command Ledger (1 Boxed Container, 2 Power Tabs) */}
          <section
            id="cockpit-ledger"
            className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
          >
            {/* Single Clean Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div role="tablist" aria-label="Executive Ledger Tabs" className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ledgerTab === 'queue'}
                    onClick={() => setLedgerTab('queue')}
                    className={`rounded-md px-3 py-1 transition-colors cursor-pointer tabular-nums ${
                      ledgerTab === 'queue'
                        ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Portfolio Ledger ({visiblePartners.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ledgerTab === 'matrix'}
                    onClick={() => setLedgerTab('matrix')}
                    className={`rounded-md px-3 py-1 transition-colors cursor-pointer ${
                      ledgerTab === 'matrix'
                        ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Territory &amp; Party Trajectory Matrix
                  </button>
                </div>

                {activeAgingBucket && ledgerTab === 'queue' && (
                  <button
                    type="button"
                    onClick={() => setActiveAgingBucket(null)}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 cursor-pointer"
                  >
                    Aging: {activeAgingBucket}
                    <X className="size-3" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search partner, territory, owner..."
                    className="h-8 w-52 sm:w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>
                {canExportData && (
                  <>
                <button
                  type="button"
                  onClick={() => {
                    downloadDashboardXlsx({
                      partners: visiblePartners,
                      territories,
                      executives,
                      scopeLabel,
                      periodMonthLabel,
                      summaryKpis: [
                        { Metric: 'Billed Sales MTD (INR)', Value: currentMtdBilled },
                        { Metric: 'Monthly Target (INR)', Value: scopedMonthlyTarget },
                        { Metric: 'EOM Run-Rate (INR)', Value: eomRunRate },
                        { Metric: 'Cash Collected MTD (INR)', Value: workingCapitalMetrics.cashCollectedMtd },
                        { Metric: 'CEI (%)', Value: workingCapitalMetrics.collectionEfficiencyPct ?? '' },
                        { Metric: 'Total Receivables (INR)', Value: totalOutstandingAmount },
                        { Metric: 'Overdue 31d+ (INR)', Value: receivablesAging.overdue31Plus },
                        { Metric: 'DSO (Days)', Value: workingCapitalMetrics.dsoDays ?? '' },
                        { Metric: 'Due Next 7d (INR)', Value: receivablesAging.dueIn7Days },
                        { Metric: 'Active Partners 90D', Value: `${workingCapitalMetrics.activePartners90d}/${scopedCustomers.length}` },
                        { Metric: 'Active Partners MTD', Value: activePartnersCount },
                        { Metric: 'Avg Dispatch TAT (Days)', Value: complianceAndTatMetrics.avgDispatchTatDays ?? '' },
                        { Metric: 'Missing GST Accounts', Value: complianceAndTatMetrics.missingGstCount },
                        { Metric: 'DL 20B/21B Alerts', Value: dlAlertCount },
                      ],
                    });
                    addToast('Downloaded multi-sheet Excel workbook (.xlsx)', 'success');
                  }}
                  disabled={allPartners.length === 0}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
                >
                  <FileSpreadsheet className="size-3.5 text-emerald-700 dark:text-emerald-400" />
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (ledgerTab === 'queue') {
                      downloadPartnersCsv(visiblePartners);
                    } else if (matrixViewMode === 'territory') {
                      downloadTerritoriesCsv(territories);
                    } else if (matrixViewMode === 'executive') {
                      downloadExecutivesCsv(executives);
                    } else {
                      downloadPartnersCsv(allPartners, 'partner-trajectory-matrix.csv');
                    }
                  }}
                  disabled={ledgerTab === 'queue' ? visiblePartners.length === 0 : allPartners.length === 0}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
                >
                  <Download className="size-3.5" />
                  CSV
                </button>
                  </>
                )}
              </div>
            </div>

            {ledgerTab === 'queue' ? (
              <FranchiseTable
                embedded
                partners={visiblePartners}
                counts={worklistCounts}
                activeTab={worklistTab}
                searchQuery={searchQuery}
                isRouting={isRoutingUnassigned}
                assignableOwners={assignableOwners}
                zeroBilledSummary={zeroBilledSummary}
                zeroBilledSegment={zeroBilledSegment}
                onZeroBilledSegmentChange={setZeroBilledSegment}
                zeroBilledSort={zeroBilledSort}
                onZeroBilledSortChange={setZeroBilledSort}
                currentMonthLabel={currentMonthFullLabel}
                prevMonthLabel={prevMonthFullLabel}
                dayOfMonth={dayOfMonth}
                onBulkAssignOwner={handleBulkAssignOwner}
                onTabChange={setWorklistTab}
                onRowClick={(partner) => openPartnerSidePanel(partner.id, 'overview')}
                onAction={handlePartnerAction}
                onLaunchCallMode={handleLaunchCallMode}
                onAutoRouteUnassigned={handleAutoRouteUnassigned}
                onExportCsv={() => downloadPartnersCsv(visiblePartners)}
                onClearFilters={() => {
                  setSearchQuery('');
                  setActiveAgingBucket(null);
                  setWorklistTab('all');
                  applySavedViewPreset('default');
                }}
              />
            ) : (
              <TerritoryCard
                embedded
                territories={territories}
                partners={allPartners}
                executivePartners={territoryDivisionPartners}
                executives={executives}
                selectedOwner={filters.owner}
                viewMode={matrixViewMode}
                activeSelection={activeSelection}
                getEntityTrendSeries={(sel) => buildSelectionTrendSeries(sel, '1y')}
                telemetrySource={opsPulse.telemetrySource}
                dayOfMonth={dayOfMonth}
                unassignedCount={unassignedCount}
                unassignedOverdue={unassignedOverdue}
                isRouting={isRoutingUnassigned}
                isSyncingTiers={isSyncingTiers}
                isSuperAdmin={isOwnerSuperAdmin}
                allocationNote={`Planning estimate only: ${formatLakh(scopedMonthlyTarget)} monthly target split proportionally across normalized territories by 6-month baseline sales share. Territories with ₹0 baseline show "No target".`}
                onViewModeChange={setMatrixViewMode}
                onOpenTierSettings={() => {
                  setTierDraft(tierThresholds);
                  setIsTierSettingsOpen(true);
                }}
                onSelectEntity={(sel) => {
                  setActiveSelection(sel);
                  if (sel) {
                    setIntelligenceTab('trajectory');
                  }
                }}
                onViewFullRecord={handleOpenFullRecord}
                onSelectTerritory={(stateName) => setSelectedTerritoryState(stateName)}
                onSelectPartner={(partnerId) => setFullRecordTarget({ type: 'partner', id: partnerId })}
                onOpenCompare={(ids) => setCompareDrawerPartnerIds(ids)}
                onSyncSuggestedTiers={handleSyncSuggestedTiers}
                onSelectOwner={(owner) => {
                  setFilters((prev) => ({ ...prev, owner }));
                  if (owner === 'unassigned') {
                    setLedgerTab('queue');
                    setWorklistTab('unassigned');
                  }
                }}
                onAutoRouteUnassigned={handleAutoRouteUnassigned}
                onUpdateQuota={handleUpdateExecutiveQuota}
                onUpdateStateQuota={handleUpdateStateQuota}
                onUpdateRole={handleUpdateExecutiveRole}
              />
            )}
          </section>
        </>
      )}

      <EntityRecordDrawer
        target={fullRecordTarget}
        customers={customers}
        partners={allPartners}
        executives={executives}
        sales={sales}
        invoices={invoices}
        payments={allPayments}
        products={products}
        remarks={remarks}
        cutoffEnd={cutoffEnd}
        onClose={() => setFullRecordTarget(null)}
        onSelectPartnerRecord={(partnerId) => setFullRecordTarget({ type: 'partner', id: partnerId })}
        onOpenLegacyFullProfile={(partnerId) => {
          setFullRecordTarget(null);
          handleOpenFullProfile(partnerId, 'overview');
        }}
      />

      {/* Contextual Side Panel — keeps manager on dashboard & preserves row/filters */}
      <PartnerDrawer
        partner={selectedPartner}
        initialSection={drawerSection}
        partnerInvoices={selectedPartnerInvoices}
        partnerTasks={selectedPartnerTasks}
        availableOwners={availableOwners}
        isDemoMode={isDemoMode}
        onClose={() => setSelectedPartnerId(null)}
        onAssignOwner={handleAssignOwner}
        onToggleCreditHold={handleToggleCreditHold}
        onRecordPayment={handleRecordPayment}
        onCreateTask={handleCreateTaskInline}
        onToggleTask={handleToggleTaskInline}
        onOpenFullProfile={(partner, tab) => handleOpenFullProfile(partner.id, tab)}
        onLogFollowUp={handleLogFollowUp}
      />

      <ActionQueueDrawer
        open={isActionQueueOpen}
        items={attentionItems}
        assignableOwners={assignableOwners}
        resolvedCount={Object.keys(resolvedAttentionMap).length}
        onClose={() => setIsActionQueueOpen(false)}
        onSelectItem={(item) => {
          if (item.partnerId) openPartnerSidePanel(item.partnerId, 'overview');
        }}
        onItemAction={handleAttentionAction}
        onAssignOwner={handleAssignOwner}
        onLaunchCallMode={handleLaunchCallMode}
        onMarkResolved={handleMarkAttentionResolved}
        onRestoreResolved={handleRestoreResolvedAttention}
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
                  openPartnerSidePanel(p.id, 'overview');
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
                    if (cust) openPartnerSidePanel(cust.id, 'overview');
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
                    openPartnerSidePanel(p.id, drilldownKpi === 'total-receivables' ? 'invoices' : 'overview');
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

      <PartnerComparisonDrawer
        open={compareDrawerPartnerIds.length >= 2}
        profiles={comparisonProfiles}
        showSuperAdminMargin={isOwnerSuperAdmin && showSuperAdminMargin}
        onClose={() => setCompareDrawerPartnerIds([])}
        onSelectPartner={(partnerId) => openPartnerSidePanel(partnerId, 'overview')}
      />

      {/* Monthly Bar Click Drilldown Modal (Works in Overall Company Scope!) */}
      <OverlayDialog
        open={selectedMonthBucket !== null}
        variant="modal"
        title={selectedMonthBucket ? `Sales Breakdown · ${selectedMonthBucket}` : 'Month Breakdown'}
        description={`Scoped to ${scopeLabel} · Click any partner to inspect invoices`}
        onClose={() => setSelectedMonthBucket(null)}
      >
        {monthDrilldownRows.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            No individual ledger sales rows recorded in {selectedMonthBucket}.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {monthDrilldownRows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => {
                  setSelectedMonthBucket(null);
                  openPartnerSidePanel(row.id, 'invoices');
                }}
                className="flex w-full items-center justify-between gap-2 py-2.5 px-1 text-left hover:bg-muted/50 rounded cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{row.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.territory} · {row.count} {row.count === 1 ? 'invoice' : 'invoices'}
                  </p>
                </div>
                <span className="text-sm font-bold tabular-nums text-foreground shrink-0">
                  {formatINR(row.amount)}
                </span>
              </button>
            ))}
          </div>
        )}
      </OverlayDialog>

      {/* Super Admin Configurable 90-Day Dynamic Tier Thresholds Modal */}
      <OverlayDialog
        open={isTierSettingsOpen}
        variant="modal"
        title="Configure 90-Day Dynamic Tier Cutoffs"
        description="Customize realized 90-day billed revenue thresholds (persisted in Supabase once Phase 12 SQL runs)"
        onClose={() => setIsTierSettingsOpen(false)}
      >
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold text-foreground">Platinum (≥ 90D ₹)</span>
            <input
              type="number"
              min={1}
              step={10000}
              value={tierDraft.platinum90d}
              onChange={(e) => setTierDraft((prev) => ({ ...prev, platinum90d: Number(e.target.value) || 0 }))}
              className="h-9 w-full rounded-md border border-border bg-background px-3 tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-foreground">Gold (≥ 90D ₹)</span>
            <input
              type="number"
              min={1}
              step={10000}
              value={tierDraft.gold90d}
              onChange={(e) => setTierDraft((prev) => ({ ...prev, gold90d: Number(e.target.value) || 0 }))}
              className="h-9 w-full rounded-md border border-border bg-background px-3 tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-foreground">Silver (≥ 90D ₹)</span>
            <input
              type="number"
              min={1}
              step={5000}
              value={tierDraft.silver90d}
              onChange={(e) => setTierDraft((prev) => ({ ...prev, silver90d: Number(e.target.value) || 0 }))}
              className="h-9 w-full rounded-md border border-border bg-background px-3 tabular-nums"
            />
          </label>
          <p className="text-[11px] text-muted-foreground">
            Bronze: &gt; ₹0 or active ≤ 90d · Dead: ₹0 in 90d and &gt; 90d idle / never ordered.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTierDraft(DEFAULT_TIER_THRESHOLDS)}
              className="h-8 rounded-md border border-border px-3 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              Reset Defaults
            </button>
            <button
              type="button"
              onClick={() => void handleSaveTierThresholds()}
              className="h-8 rounded-md bg-[#0F1E3D] px-3 text-xs font-semibold text-white hover:bg-[#1E3A8A] cursor-pointer"
            >
              Save Thresholds
            </button>
          </div>
        </div>
      </OverlayDialog>

      <AddClientDialog
        open={isAddClientOpen}
        territories={allIndianStates}
        divisions={divisionOptions.filter((d) => d.value !== 'all')}
        owners={availableOwners}
        recommendOwner={(territory) => recommendOwnerForTerritory(territory, customers, availableOwners)}
        onClose={() => setIsAddClientOpen(false)}
        onSubmit={handleCreateClient}
      />
    </div>
  );
};

export default Dashboard;
