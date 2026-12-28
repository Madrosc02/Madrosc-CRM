import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  BellRing,
  CheckCircle2,
  Clock,
  Inbox,
  MessageSquareReply,
  PhoneCall,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { ResumeCallSessionBanner } from '../../components/call-mode/ResumeCallSessionBanner';
import { useCallModeSession } from '../../hooks/useCallModeSession';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import { formatCallbackIst } from '../../components/common/FollowUpDateTimePicker';
import {
  formatDailyAvgTalkTime,
  formatTalkTimeMinutes,
  getMonopolyHoldStatus,
  getSpeedToLeadMinutes,
  isConnectedDisposition,
  LEAD_EXECUTIVES,
  LEAD_STAGES,
} from '../../lib/leadsEngine';
import type { AcquisitionTask, AcquisitionTaskStatus, Lead } from '../../types';
import { AddLeadDrawer } from '../../components/leads/AddLeadDrawer';
import { CreateAndTagTaskModal } from '../../components/leads/CreateAndTagTaskModal';
import { UnpaidProformasAlertPanel } from '../../components/leads/UnpaidProformasAlertPanel';
import { LeadDossierDrawer } from '../../components/leads/LeadDossierDrawer';
import { RateApprovalsQueuePanel } from '../../components/leads/RateApprovalsQueuePanel';
import { ConvertLeadWizardModal } from '../../components/leads/ConvertLeadWizardModal';
import { TerritoryStatusPill } from '../../components/leads/TerritoryStatusPill';
import { NewAddedLeadsPanel } from '../../components/leads/NewAddedLeadsPanel';
import {
  buildTouchedLeadIds,
  isStrictScheduledLead,
} from '../../lib/leadQueueRules';
import { filterProformasByWorkspace } from '../../lib/partnerProforma';
import FadeIn from '../../components/ui/FadeIn';

type DateRangePreset = 'today' | '7d' | '30d' | 'month' | 'quarter';
type CallQueueFilter = 'all' | 'overdue' | 'today';
type TaskHubTab = 'my_tasks' | 'delegated' | 'inbox';

const DATE_RANGE_OPTIONS: { id: DateRangePreset; label: string; subtitle: string; days: number }[] = [
  { id: 'today', label: 'Today', subtitle: 'Today (Intraday)', days: 1 },
  { id: '7d', label: 'Last 7 Days', subtitle: 'Last 7 Days', days: 7 },
  { id: '30d', label: 'Last 30 Days', subtitle: 'Last 30 Days', days: 30 },
  { id: 'month', label: 'This Month', subtitle: 'This Month MTD', days: Math.max(1, new Date().getDate()) },
  { id: 'quarter', label: 'Quarter', subtitle: 'Last 90 Days (Quarter)', days: 90 },
];

function isWithinDatePreset(iso: string | null | undefined, preset: DateRangePreset): boolean {
  if (!iso) return false;
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return false;
  const now = new Date();
  if (preset === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return ts >= start;
  }
  if (preset === '7d') return ts >= Date.now() - 7 * 86_400_000;
  if (preset === '30d') return ts >= Date.now() - 30 * 86_400_000;
  if (preset === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return ts >= start;
  }
  return ts >= Date.now() - 90 * 86_400_000;
}

function getBucketLabels(preset: DateRangePreset): { key: string; label: string; startMs: number; endMs: number }[] {
  const now = new Date();
  if (preset === 'today') {
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return [
      { key: '09-12', label: '9a–12p', startMs: dayStart, endMs: dayStart + 12 * 3_600_000 },
      { key: '12-15', label: '12p–3p', startMs: dayStart + 12 * 3_600_000, endMs: dayStart + 15 * 3_600_000 },
      { key: '15-18', label: '3p–6p', startMs: dayStart + 15 * 3_600_000, endMs: dayStart + 18 * 3_600_000 },
      { key: '18-24', label: '6p+', startMs: dayStart + 18 * 3_600_000, endMs: dayStart + 24 * 3_600_000 },
    ];
  }
  if (preset === '7d') {
    return Array.from({ length: 7 }, (_, idx) => {
      const i = 6 - idx;
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const startMs = d.getTime();
      return {
        key: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        startMs,
        endMs: startMs + 86_400_000,
      };
    });
  }
  const totalDays = preset === 'quarter' ? 90 : 30;
  const buckets = preset === 'quarter' ? 6 : 5;
  const spanDays = Math.ceil(totalDays / buckets);
  return Array.from({ length: buckets }, (_, idx) => {
    const startOffset = (buckets - idx) * spanDays;
    const endOffset = (buckets - 1 - idx) * spanDays;
    const startMs = Date.now() - startOffset * 86_400_000;
    const endMs = idx === buckets - 1 ? Date.now() + 3_600_000 : Date.now() - endOffset * 86_400_000;
    const sDate = new Date(startMs);
    return {
      key: `b-${idx}`,
      label: `${sDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`,
      startMs,
      endMs,
    };
  });
}

const FUNNEL_COLORS = [
  '#3b82f6',
  '#6366f1',
  '#06b6d4',
  '#8b5cf6',
  '#f59e0b',
  '#10b981',
  '#64748b',
];

const PRIORITY_BADGE: Record<AcquisitionTask['priority'], string> = {
  High: 'border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300',
  Medium: 'border-amber-500/35 bg-amber-50/75 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300',
  Low: 'border-sky-500/35 bg-sky-50/75 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300',
};

const TASK_STATUS_BADGE: Record<AcquisitionTaskStatus, string> = {
  Pending: 'border-amber-500/35 bg-amber-50/75 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300',
  'In Progress': 'border-sky-500/35 bg-sky-50/75 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300',
  'Replied / Approved': 'border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300',
  Completed: 'border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300',
};

export const AcquisitionDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const {
    session: callModeSession,
    isFromPreviousDay: callSessionPrevDay,
    restartSession: restartCallSession,
  } = useCallModeSession('leads_acquisition');
  const { enterpriseRole, userDisplayName, user } = useAuth();
  const { customers, sales } = useApp();
  const {
    leads,
    leadActivities,
    leadProformas,
    sampleDispatches,
    rateApprovals,
    collateralShareEvents,
    collaterals,
    acquisitionTargets,
    acquisitionTasks,
    getDistrictAvailability,
    rescheduleLeadFollowup,
    replyOrUpdateAcquisitionTask,
    sendTaskReminder,
  } = useLeads();

  const isManager = enterpriseRole === 'super_admin' || enterpriseRole === 'sales_manager';
  const rawActorName = userDisplayName || user?.email?.split('@')[0] || 'Executive';
  const matchedOwnExec = useMemo(() => {
    const exact = LEAD_EXECUTIVES.find(
      (ex) => ex.toLowerCase() === rawActorName.trim().toLowerCase(),
    );
    if (exact) return exact;
    const firstWord = rawActorName.trim().split(/\s+/)[0]?.toLowerCase() || '';
    return (
      LEAD_EXECUTIVES.find((ex) => ex.toLowerCase().startsWith(firstWord)) || LEAD_EXECUTIVES[0]
    );
  }, [rawActorName]);

  const [selectedExecScope, setSelectedExecScope] = useState<string>('ALL');
  const effectiveExecScope = isManager ? selectedExecScope : matchedOwnExec;

  const [dateRange, setDateRange] = useState<DateRangePreset>('30d');
  const [callQueueFilter, setCallQueueFilter] = useState<CallQueueFilter>('all');
  const [taskHubTab, setTaskHubTab] = useState<TaskHubTab>('my_tasks');

  // Modals / Inline States
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [dossierLeadId, setDossierLeadId] = useState<string | null>(null);
  const [convertLead, setConvertLead] = useState<Lead | null>(null);
  const [snoozeLeadId, setSnoozeLeadId] = useState<string | null>(null);
  const [snoozeCustomIso, setSnoozeCustomIso] = useState('');
  const [replyingTaskId, setReplyingTaskId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyStatus, setReplyStatus] = useState<AcquisitionTaskStatus>('Replied / Approved');
  const [remindingTaskId, setRemindingTaskId] = useState<string | null>(null);

  const activeRangeMeta = useMemo(
    () => DATE_RANGE_OPTIONS.find((d) => d.id === dateRange) || DATE_RANGE_OPTIONS[2],
    [dateRange],
  );

  // Scoped Leads by Executive
  const execLeads = useMemo(
    () =>
      effectiveExecScope === 'ALL'
        ? leads
        : leads.filter(
            (l) =>
              l.assignedTo.toLowerCase() === effectiveExecScope.toLowerCase() ||
              l.convertedBy?.toLowerCase() === effectiveExecScope.toLowerCase(),
          ),
    [leads, effectiveExecScope],
  );

  // Scoped Leads within selected Date Preset
  const periodLeads = useMemo(
    () => execLeads.filter((l) => isWithinDatePreset(l.createdAt, dateRange)),
    [execLeads, dateRange],
  );

  // Build map of repeat billing per customerId from sales (fallback to salesThisMonth if no individual sale records)
  const repeatBillingByClientId = useMemo(() => {
    const map = new Map<string, number>();
    const hasSaleLines = new Set<string>();
    for (const s of sales) {
      if (!isWithinDatePreset(s.date, dateRange)) continue;
      hasSaleLines.add(s.customerId);
      map.set(s.customerId, (map.get(s.customerId) || 0) + (Number(s.amount) || 0));
    }
    for (const c of customers) {
      if (!hasSaleLines.has(c.id) && (c.salesThisMonth || 0) > 0) {
        map.set(c.id, Number(c.salesThisMonth) || 0);
      }
    }
    return map;
  }, [sales, customers, dateRange]);

  const metrics = useMemo(() => {
    const currentMonthKey = new Date().toISOString().slice(0, 7);

    // Target calculation from acquisitionTargets
    const monthTargets = LEAD_EXECUTIVES.map((exec) => {
      const exact = acquisitionTargets.find(
        (t) => t.monthKey === currentMonthKey && t.executiveName === exec,
      );
      const fallback = acquisitionTargets.find((t) => t.executiveName === exec);
      return {
        exec,
        targetRevenue: exact?.targetRevenue ?? fallback?.targetRevenue ?? 500000,
        targetConversions: exact?.targetConversions ?? fallback?.targetConversions ?? 4,
      };
    });

    const activeTargets =
      effectiveExecScope === 'ALL'
        ? monthTargets
        : monthTargets.filter((t) => t.exec.toLowerCase() === effectiveExecScope.toLowerCase());

    const assignedTargetRevenue = activeTargets.reduce((s, t) => s + t.targetRevenue, 0);
    const assignedTargetParties = activeTargets.reduce((s, t) => s + t.targetConversions, 0);

    // Converted partners in period (check convertedAt || updatedAt)
    const convertedInPeriod = execLeads.filter(
      (l) =>
        l.stage === 'Converted' &&
        isWithinDatePreset(l.convertedAt || l.updatedAt || l.createdAt, dateRange),
    );
    const openingOrderRevenue = convertedInPeriod.reduce(
      (s, l) => s + (l.expectedFirstOrderValue || 0),
      0,
    );
    const repeatBillingRevenue = convertedInPeriod.reduce((s, l) => {
      if (!l.convertedClientId) return s;
      return s + (repeatBillingByClientId.get(l.convertedClientId) || 0);
    }, 0);
    const totalBusinessGenerated = openingOrderRevenue + repeatBillingRevenue;

    const achievedRevenue = openingOrderRevenue;
    const attainmentPct =
      assignedTargetRevenue > 0
        ? Math.min(100, Math.round((achievedRevenue / assignedTargetRevenue) * 100))
        : 0;
    const pendingRevenue = Math.max(0, assignedTargetRevenue - achievedRevenue);
    const pendingParties = Math.max(0, assignedTargetParties - convertedInPeriod.length);

    // Remaining days in current calendar month for Required Daily Run-Rate
    const now = new Date();
    const lastDayOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const remainingDaysInMonth = Math.max(1, lastDayOfMonth - now.getDate() + 1);
    const requiredDailyRunRate = Math.round(pendingRevenue / remainingDaysInMonth);

    // Row 2: Call Velocity, Talk-Time & Conversion Metrics
    const execLeadIds = new Set(execLeads.map((l) => l.id));
    const scopedCallActivities = leadActivities.filter((a) => {
      if (a.activityType !== 'Call') return false;
      if (effectiveExecScope !== 'ALL') {
        const byExec = a.performedBy?.toLowerCase() === effectiveExecScope.toLowerCase();
        if (!byExec && !execLeadIds.has(a.leadId)) return false;
      }
      return true;
    });

    const todayCalls = scopedCallActivities.filter((a) => isWithinDatePreset(a.createdAt, 'today'));
    const periodCalls = scopedCallActivities.filter((a) => isWithinDatePreset(a.createdAt, dateRange));

    // PHASE 5B: Distinct Leads Engaged = unique lead_id with >=1 remark/call activity OR >=1 Proforma Invoice
    const scopedRemarkActivities = leadActivities.filter((a) => {
      if (effectiveExecScope !== 'ALL') {
        const byExec = a.performedBy?.toLowerCase() === effectiveExecScope.toLowerCase();
        if (!byExec && !execLeadIds.has(a.leadId)) return false;
      }
      return a.activityType === 'Call' || a.activityType === 'Note' || Boolean(a.notes?.trim());
    });
    const acquisitionProformas = filterProformasByWorkspace(leadProformas, 'acquisition');
    const scopedProformas = acquisitionProformas.filter((p) => {
      if (!p.leadId) return false;
      if (effectiveExecScope !== 'ALL') {
        const byExec = p.createdBy?.toLowerCase() === effectiveExecScope.toLowerCase();
        if (!byExec && !execLeadIds.has(p.leadId)) return false;
      }
      return true;
    });

    const todayRemarks = scopedRemarkActivities.filter((a) => isWithinDatePreset(a.createdAt, 'today'));
    const todayProformas = scopedProformas.filter((p) => isWithinDatePreset(p.createdAt, 'today'));
    const todayEngagedLeadIds = new Set<string>([
      ...todayRemarks.map((a) => a.leadId),
      ...todayProformas.map((p) => p.leadId as string),
    ]);

    const periodRemarks = scopedRemarkActivities.filter((a) => isWithinDatePreset(a.createdAt, dateRange));
    const periodProformas = scopedProformas.filter((p) => isWithinDatePreset(p.createdAt, dateRange));
    const periodEngagedLeadIds = new Set<string>([
      ...periodRemarks.map((a) => a.leadId),
      ...periodProformas.map((p) => p.leadId as string),
    ]);

    const endOfTodayMs = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999,
    ).getTime();
    const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    const followupsDoneToday = execLeads.filter(
      (l) =>
        l.lastCallDisposition &&
        isWithinDatePreset(l.updatedAt, 'today') &&
        todayCalls.some((c) => c.leadId === l.id),
    ).length;

    const followupsPendingToday = execLeads.filter((l) => {
      if (l.stage === 'Converted' || l.stage === 'Lost') return false;
      if (!l.nextFollowupAt) return l.stage === 'New';
      const ts = new Date(l.nextFollowupAt).getTime();
      return !Number.isNaN(ts) && ts <= endOfTodayMs;
    }).length;
    const totalFollowupsToday = Math.max(followupsDoneToday + followupsPendingToday, followupsDoneToday);

    const workingDays = Math.max(1, activeRangeMeta.days);
    const totalEngagedLeadsInPeriod = periodEngagedLeadIds.size;
    const dailyAvgCalls = Math.round((totalEngagedLeadsInPeriod / workingDays) * 10) / 10;

    const connectedCalls = periodCalls.filter(
      (c) =>
        c.isConnected ||
        isConnectedDisposition(c.outcome || '') ||
        (c.durationSeconds || 0) > 0,
    );
    const totalTalkSeconds = connectedCalls.reduce(
      (s, c) => s + (Number(c.durationSeconds) || 0),
      0,
    );
    const avgTalkSeconds =
      connectedCalls.length > 0 ? Math.round(totalTalkSeconds / connectedCalls.length) : 0;

    // Lead Conversion Rate across Total Allocated Leads in period
    const totalAllocatedLeads = execLeads.length;
    const allConvertedLeads = execLeads.filter((l) => l.stage === 'Converted');
    const allActiveLeads = execLeads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost');
    const allLostLeads = execLeads.filter((l) => l.stage === 'Lost');
    const convRate =
      totalAllocatedLeads > 0
        ? Math.round((allConvertedLeads.length / totalAllocatedLeads) * 1000) / 10
        : 0;
    const periodConvRate =
      periodLeads.length > 0
        ? Math.round((convertedInPeriod.length / periodLeads.length) * 1000) / 10
        : convRate;
    const convDelta = Math.round((periodConvRate - convRate) * 10) / 10;

    // Row 3 Left Chart: Business Generated & Parties Converted Over Time
    const buckets = getBucketLabels(dateRange);
    const revenueTrendData = buckets.map((b) => {
      const bucketConverted = execLeads.filter((l) => {
        if (l.stage !== 'Converted') return false;
        const ts = new Date(l.convertedAt || l.updatedAt || l.createdAt).getTime();
        return ts >= b.startMs && ts < b.endMs;
      });
      const bizVal = bucketConverted.reduce((s, l) => {
        const repeat = l.convertedClientId ? repeatBillingByClientId.get(l.convertedClientId) || 0 : 0;
        return s + (l.expectedFirstOrderValue || 0) + repeat;
      }, 0);
      return {
        label: b.label,
        partiesConverted: bucketConverted.length,
        businessGenerated: bizVal,
      };
    });

    // Row 3 Right Chart: Lead Portfolio Lifecycle & Stage Distribution (whole numbers)
    const stageDistribution = LEAD_STAGES.map((stage, idx) => {
      const stageList = execLeads.filter((l) => l.stage === stage);
      const val = stageList.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
      return {
        stage:
          stage === 'Price List / Sample Kit Sent'
            ? 'Sample / Rate'
            : stage === 'Pitching & Negotiation'
            ? 'Negotiation'
            : stage,
        fullStage: stage,
        count: stageList.length,
        value: val,
        pct:
          totalAllocatedLeads > 0
            ? Math.round((stageList.length / totalAllocatedLeads) * 100)
            : 0,
        color: FUNNEL_COLORS[idx] || '#3b82f6',
      };
    });

    // Row 4 Left: Scheduled & Overdue Calls Queue + Collateral Viewed alerts
    const viewedMap = new Map<string, number>();
    for (const ev of collateralShareEvents) {
      if (ev.openCount > 0) {
        viewedMap.set(ev.leadId, (viewedMap.get(ev.leadId) || 0) + ev.openCount);
      }
    }

    const touchedIds = buildTouchedLeadIds({
      leads: execLeads,
      leadActivities,
      leadProformas: acquisitionProformas,
      sampleDispatches,
      rateApprovals,
    });

    const scheduledQueue = execLeads
      .filter((l) => isStrictScheduledLead(l, touchedIds))
      .map((l) => {
        const targetTs = new Date(l.nextFollowupAt as string).getTime();
        const isOverdue = targetTs < Date.now();
        const isToday = !isOverdue && targetTs >= startOfTodayMs && targetTs <= endOfTodayMs;
        const diffMins = Math.max(1, Math.round(Math.abs(Date.now() - targetTs) / 60_000));
        const timeTag = isOverdue
          ? `${formatCallbackIst(l.nextFollowupAt)} · Overdue`
          : formatCallbackIst(l.nextFollowupAt);
        return {
          lead: l,
          isOverdue,
          isToday,
          targetTs,
          timeTag,
          collateralOpens: viewedMap.get(l.id) || 0,
        };
      })
      .sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue) || a.targetTs - b.targetTs);

    // Row 4 Right: Leaderboard + Active Monopoly Holds
    const execLeaderboard = LEAD_EXECUTIVES.map((exec) => {
      const mine = leads.filter(
        (l) => l.assignedTo === exec || l.convertedBy === exec,
      );
      const attempts = mine.reduce((s, l) => s + (l.callAttempts || 0), 0);
      const connected = mine.reduce((s, l) => s + (l.callsConnected || 0), 0);
      const holds = mine.filter((l) => getMonopolyHoldStatus(l).isActiveHold).length;
      const converted = mine.filter((l) => l.stage === 'Converted');
      const rev = converted.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
      const tgt =
        monthTargets.find((t) => t.exec === exec)?.targetRevenue ?? 500000;
      const speedList = mine
        .map((l) => getSpeedToLeadMinutes(l))
        .filter((m): m is number => m !== null);
      const avgSla =
        speedList.length > 0
          ? Math.round(speedList.reduce((a, b) => a + b, 0) / speedList.length)
          : null;
      return {
        exec,
        assigned: mine.length,
        connectRate: attempts > 0 ? Math.round((connected / attempts) * 100) : 0,
        holds,
        convertedCount: converted.length,
        revenue: rev,
        attainmentPct: tgt > 0 ? Math.round((rev / tgt) * 100) : 0,
        avgSla,
      };
    });

    const monopolyHolds = execLeads.filter((l) => getMonopolyHoldStatus(l).isActiveHold);
    const collateralAlerts = collateralShareEvents
      .filter((ev) => ev.openCount > 0)
      .map((ev) => ({
        event: ev,
        lead: execLeads.find((l) => l.id === ev.leadId) || null,
        collateral: collaterals.find((c) => c.id === ev.collateralId) || null,
      }))
      .filter((item): item is { event: typeof item.event; lead: Lead; collateral: typeof item.collateral } =>
        Boolean(item.lead),
      )
      .slice(0, 4);

    return {
      assignedTargetRevenue,
      assignedTargetParties,
      achievedRevenue,
      convertedCount: convertedInPeriod.length,
      attainmentPct,
      pendingRevenue,
      pendingParties,
      requiredDailyRunRate,
      openingOrderRevenue,
      repeatBillingRevenue,
      totalBusinessGenerated,
      callsTodayCount: todayEngagedLeadIds.size,
      todayRemarksCount: todayRemarks.length,
      todayProformasCount: todayProformas.length,
      periodRemarksCount: periodRemarks.length,
      periodProformasCount: periodProformas.length,
      followupsDoneToday,
      totalFollowupsToday,
      dailyAvgCalls,
      avgTalkSeconds,
      totalTalkSeconds,
      workingDays,
      convRate,
      convDelta,
      totalAllocatedLeads,
      activePortfolioCount: allActiveLeads.length,
      wonPortfolioCount: allConvertedLeads.length,
      lostPortfolioCount: allLostLeads.length,
      revenueTrendData,
      stageDistribution,
      scheduledQueue,
      overdueCallsCount: scheduledQueue.filter((q) => q.isOverdue).length,
      todayCallsDueCount: scheduledQueue.filter((q) => q.isToday).length,
      execLeaderboard,
      monopolyHolds,
      collateralAlerts,
    };
  }, [
    acquisitionTargets,
    effectiveExecScope,
    execLeads,
    periodLeads,
    dateRange,
    activeRangeMeta.days,
    repeatBillingByClientId,
    leadActivities,
    leadProformas,
    sampleDispatches,
    rateApprovals,
    leads,
    collateralShareEvents,
    collaterals,
  ]);

  const filteredCallsQueue = useMemo(() => {
    if (callQueueFilter === 'overdue') return metrics.scheduledQueue.filter((q) => q.isOverdue);
    if (callQueueFilter === 'today') return metrics.scheduledQueue.filter((q) => q.isToday);
    return metrics.scheduledQueue;
  }, [metrics.scheduledQueue, callQueueFilter]);

  const calledLeadIds = useMemo(
    () =>
      buildTouchedLeadIds({
        leads: execLeads,
        leadActivities,
        leadProformas: filterProformasByWorkspace(leadProformas, 'acquisition'),
        sampleDispatches,
        rateApprovals,
      }),
    [execLeads, leadActivities, leadProformas, sampleDispatches, rateApprovals],
  );

  // Task Hub Filtering by Scope / Actor
  const activeActorForTasks =
    effectiveExecScope === 'ALL' ? matchedOwnExec : effectiveExecScope;

  const myTodayOverdueTasks = useMemo(() => {
    const endOfTodayMs = new Date().setHours(23, 59, 59, 999);
    return acquisitionTasks
      .filter((t) => {
        if (t.status === 'Completed') return false;
        const matchActor =
          effectiveExecScope === 'ALL'
            ? true
            : t.assignedTo.toLowerCase() === effectiveExecScope.toLowerCase();
        if (!matchActor) return false;
        const dueMs = new Date(t.dueAt).getTime();
        return Number.isNaN(dueMs) || dueMs <= endOfTodayMs + 2 * 86_400_000;
      })
      .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
  }, [acquisitionTasks, effectiveExecScope]);

  const delegatedTasks = useMemo(
    () =>
      acquisitionTasks
        .filter((t) =>
          effectiveExecScope === 'ALL'
            ? t.createdBy.toLowerCase() !== t.assignedTo.toLowerCase()
            : t.createdBy.toLowerCase() === effectiveExecScope.toLowerCase(),
        )
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [acquisitionTasks, effectiveExecScope],
  );

  const escalationInboxTasks = useMemo(
    () =>
      acquisitionTasks
        .filter((t) => {
          if (isManager && effectiveExecScope === 'ALL') {
            return (
              t.assignedTo === 'Management' ||
              t.assignedTo === 'Accounts' ||
              t.status === 'Pending' ||
              t.status === 'In Progress'
            );
          }
          return (
            t.assignedTo.toLowerCase() === activeActorForTasks.toLowerCase() ||
            (isManager && t.assignedTo === 'Management')
          );
        })
        .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()),
    [acquisitionTasks, isManager, effectiveExecScope, activeActorForTasks],
  );

  const handleQuickSnooze = async (leadId: string, iso: string, label: string) => {
    try {
      await rescheduleLeadFollowup(leadId, iso);
      setSnoozeLeadId(null);
      setSnoozeCustomIso('');
      addToast(`Rescheduled follow-up to ${label}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to reschedule', 'error');
    }
  };

  const handleMarkTaskDone = async (task: AcquisitionTask) => {
    try {
      await replyOrUpdateAcquisitionTask({
        taskId: task.id,
        status: 'Completed',
        assigneeResponse: task.assigneeResponse || `Completed by ${activeActorForTasks}.`,
      });
      addToast(`Marked "${task.title}" completed.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update task', 'error');
    }
  };

  const handleSubmitTaskReply = async (task: AcquisitionTask) => {
    if (!replyDraft.trim() && replyStatus !== 'Completed') return;
    try {
      await replyOrUpdateAcquisitionTask({
        taskId: task.id,
        status: replyStatus,
        assigneeResponse: replyDraft.trim() || task.assigneeResponse,
      });
      setReplyingTaskId(null);
      setReplyDraft('');
      addToast(`Response synced back to ${task.createdBy}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to send task response', 'error');
    }
  };

  const handleSendReminder = async (task: AcquisitionTask) => {
    setRemindingTaskId(task.id);
    try {
      await sendTaskReminder(task.id);
      addToast(`Reminded Just Now — Escalation alert sent to ${task.assignedTo}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to send reminder', 'error');
    } finally {
      setRemindingTaskId(null);
    }
  };

  const personalRow =
    metrics.execLeaderboard.find(
      (r) => r.exec.toLowerCase() === activeActorForTasks.toLowerCase(),
    ) || metrics.execLeaderboard[0];

  return (
    <div className="space-y-5">
      {/* TOP STICKY CONTROL HEADER */}
      <div className="sticky top-0 z-30 -mx-4 px-4 py-3 md:-mx-6 md:px-6 border-b border-border bg-card/95 backdrop-blur flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Acquisition Command
            </h1>
            {isManager ? (
              <select
                aria-label="Executive Scope Filter"
                value={selectedExecScope}
                onChange={(e) => setSelectedExecScope(e.target.value)}
                className="rounded-lg border border-primary/40 bg-info-soft px-3 py-1 text-xs font-bold text-primary focus:outline-none cursor-pointer"
              >
                <option value="ALL">All Executives (Merged)</option>
                {LEAD_EXECUTIVES.map((ex) => (
                  <option key={ex} value={ex}>
                    {ex}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <UserCheck className="size-3.5" />
                My Performance View ({matchedOwnExec})
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Target attainment, talk-time velocity, scheduled callbacks &amp; two-way delegation ({activeRangeMeta.subtitle})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap rounded-lg border border-border bg-background p-1 text-xs">
            {DATE_RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDateRange(opt.id)}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                  dateRange === opt.id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer whitespace-nowrap"
          >
            <Plus className="size-3.5" />
            Add Lead
          </button>

          <button
            type="button"
            onClick={() => setIsTaskModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-50/75 dark:bg-amber-950/35 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-200 hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <BellRing className="size-3.5" />
            Create &amp; Tag Task
          </button>

          <button
            type="button"
            onClick={() => navigate('/leads/call-mode')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer whitespace-nowrap"
          >
            <PhoneCall className="size-3.5" />
            Launch Call Mode
          </button>
        </div>
      </div>

      <ResumeCallSessionBanner
        session={callModeSession}
        isFromPreviousDay={callSessionPrevDay}
        entityLabel="Lead"
        onResume={() => navigate('/leads/call-mode')}
        onStartFromFirst={() => {
          restartCallSession();
          navigate('/leads/call-mode?start=1');
        }}
      />

      {/* ROW 1 — TARGET ATTAINMENT & BUSINESS GENERATED (4 CARDS) */}
      <FadeIn>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {/* Card 1: Assigned Target */}
          <div className="card-base relative overflow-hidden p-4">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-primary" />
            <div className="flex items-start justify-between mb-2">
              <span className="size-8 rounded-lg flex items-center justify-center bg-info-soft text-primary">
                <Target className="size-4" />
              </span>
              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold text-foreground tabular-nums">
                {metrics.assignedTargetParties} New Parties
              </span>
            </div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Assigned Target
            </p>
            <h3 className="mt-1 text-2xl font-bold text-foreground leading-none tabular-nums">
              {formatLakhs(metrics.assignedTargetRevenue)}
            </h3>
            <p className="text-[11px] text-muted-foreground mt-1.5">
              {effectiveExecScope === 'ALL' ? 'Combined team monthly quota' : `${effectiveExecScope} monthly quota`}
            </p>
          </div>

          {/* Card 2: Achieved Target */}
          <div className="card-base relative overflow-hidden p-4">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600" />
            <div className="flex items-start justify-between mb-2">
              <span className="size-8 rounded-lg flex items-center justify-center bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300">
                <Award className="size-4" />
              </span>
              <span className="rounded-full border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {metrics.attainmentPct}% Attained
              </span>
            </div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Achieved Target
            </p>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <h3 className="text-2xl font-bold text-foreground leading-none tabular-nums">
                {formatLakhs(metrics.achievedRevenue)}
              </h3>
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {metrics.convertedCount} Parties Won
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${metrics.attainmentPct}%` }}
              />
            </div>
          </div>

          {/* Card 3: Pending Target & Ask Rate */}
          <div className="card-base relative overflow-hidden p-4">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-amber-500" />
            <div className="flex items-start justify-between mb-2">
              <span className="size-8 rounded-lg flex items-center justify-center bg-amber-50/75 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300">
                <Clock className="size-4" />
              </span>
              <span className="rounded-full border border-amber-500/35 bg-amber-50/75 dark:bg-amber-950/35 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                {metrics.pendingParties} Parties Left
              </span>
            </div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Pending Target &amp; Ask Rate
            </p>
            <h3 className="mt-1 text-2xl font-bold text-foreground leading-none tabular-nums">
              {formatLakhs(metrics.pendingRevenue)}
            </h3>
            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 mt-1.5 tabular-nums">
              Required Daily Run-Rate: {formatINR(metrics.requiredDailyRunRate)}/day
            </p>
          </div>

          {/* Card 4: Total Business Generated */}
          <div className="card-base relative overflow-hidden p-4">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-purple-600" />
            <div className="flex items-start justify-between mb-2">
              <span className="size-8 rounded-lg flex items-center justify-center bg-sky-50/75 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300">
                <TrendingUp className="size-4" />
              </span>
              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold text-foreground tabular-nums">
                {metrics.convertedCount} Sale Parties
              </span>
            </div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Total Business Generated
            </p>
            <h3 className="mt-1 text-2xl font-bold text-foreground leading-none tabular-nums">
              {formatLakhs(metrics.totalBusinessGenerated)}
            </h3>
            <p className="text-[11px] text-muted-foreground mt-1.5 truncate tabular-nums">
              Opening {formatLakhs(metrics.openingOrderRevenue)} + Repeat {formatLakhs(metrics.repeatBillingRevenue)}
            </p>
          </div>
        </div>
      </FadeIn>

      {/* ROW 2 — CALL VELOCITY, TALK-TIME & CONVERSION METRICS (5 CARDS) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="card-base p-4">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Calls Made Today vs. Follow-Ups
            </p>
            <PhoneCall className="size-3.5 text-primary" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold text-foreground tabular-nums">
              {metrics.callsTodayCount} Leads Called Today
            </span>
          </div>
          <p className="mt-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
            {metrics.todayRemarksCount} remarks · {metrics.todayProformasCount} proformas
          </p>
          <p className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
            {metrics.followupsDoneToday}/{metrics.totalFollowupsToday} Today&apos;s Follow-Ups Done
          </p>
        </div>

        <div className="card-base p-4">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Daily Avg Calls
            </p>
            <Activity className="size-3.5 text-sky-600 dark:text-sky-400" />
          </div>
          <h3 className="mt-1.5 text-xl font-bold text-foreground tabular-nums">
            {metrics.dailyAvgCalls} / day
          </h3>
          <p className="mt-0.5 text-[10px] text-muted-foreground tabular-nums">
            {metrics.periodRemarksCount} remarks · {metrics.periodProformasCount} proformas
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Distinct leads across {metrics.workingDays}d ({activeRangeMeta.label})
          </p>
        </div>

        <div className="card-base p-4">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Avg Talk-Time / Call
            </p>
            <Timer className="size-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <h3 className="mt-1.5 text-xl font-bold text-foreground tabular-nums font-mono">
            {formatTalkTimeMinutes(metrics.avgTalkSeconds)}
          </h3>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Per connected call ({activeRangeMeta.label})
          </p>
        </div>

        <div className="card-base p-4">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Daily Avg Talk-Time
            </p>
            <Clock className="size-3.5 text-purple-600 dark:text-purple-400" />
          </div>
          <h3 className="mt-1.5 text-xl font-bold text-foreground tabular-nums">
            {formatDailyAvgTalkTime(metrics.totalTalkSeconds, metrics.workingDays)}
          </h3>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Total logged: {formatTalkTimeMinutes(metrics.totalTalkSeconds)}
          </p>
        </div>

        <div className="card-base p-4">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Lead Conversion Rate
            </p>
            <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <h3 className="text-xl font-bold text-foreground tabular-nums">{metrics.convRate}%</h3>
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                metrics.convDelta >= 0
                  ? 'bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50/75 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300'
              }`}
            >
              {metrics.convDelta >= 0 ? `+${metrics.convDelta}%` : `${metrics.convDelta}%`} period delta
            </span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
            {metrics.wonPortfolioCount} Converted ÷ {metrics.totalAllocatedLeads} Allocated
          </p>
        </div>
      </div>

      {/* PHASE 6A: Unpaid Proformas (>48h Follow-Up) — strictly scoped to Acquisition */}
      <UnpaidProformasAlertPanel proformas={filterProformasByWorkspace(leadProformas, 'acquisition')} />

      {/* ROW 3 — EXECUTIVE CHARTS ROW (2 SIDE-BY-SIDE CARDS) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: Business Generated & Parties Converted Over Time */}
        <section className="card-base p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="size-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-foreground">
                Business Generated &amp; Parties Converted Over Time
              </h2>
            </div>
            <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {activeRangeMeta.subtitle}
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={metrics.revenueTrendData}
                margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <YAxis
                  yAxisId="left"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 100000)}L`}
                  tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--popover)',
                    borderColor: 'var(--border)',
                    borderRadius: '0.5rem',
                    fontSize: '12px',
                    color: 'var(--popover-foreground)',
                  }}
                  formatter={(value: any, name: any) =>
                    name === 'Business Generated (₹)'
                      ? [formatINR(Number(value) || 0), name]
                      : [`${value} parties`, name]
                  }
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  yAxisId="left"
                  dataKey="partiesConverted"
                  name="Converted Parties"
                  fill="#3b82f6"
                  radius={[4, 4, 0, 0]}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="businessGenerated"
                  name="Business Generated (₹)"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={{ r: 3.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Right: Lead Portfolio Lifecycle & Stage Distribution */}
        <section className="card-base p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="size-4 text-primary" />
              <h2 className="text-sm font-bold text-foreground">
                Lead Portfolio Lifecycle &amp; Stage Distribution
              </h2>
            </div>
            <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {activeRangeMeta.subtitle}
            </span>
          </div>

          {/* Lifecycle Summary Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg border border-border bg-muted/40 px-2.5 py-1.5">
              <p className="text-[10px] font-semibold text-muted-foreground">Total Allocated</p>
              <p className="font-bold text-foreground tabular-nums">{metrics.totalAllocatedLeads}</p>
            </div>
            <div className="rounded-lg border border-sky-500/35 bg-sky-50/75 dark:bg-sky-950/35 px-2.5 py-1.5">
              <p className="text-[10px] font-semibold text-sky-700 dark:text-sky-300">Active Pipeline</p>
              <p className="font-bold text-sky-900 dark:text-sky-100 tabular-nums">
                {metrics.activePortfolioCount}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-2.5 py-1.5">
              <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                Converted (Won)
              </p>
              <p className="font-bold text-emerald-900 dark:text-emerald-100 tabular-nums">
                {metrics.wonPortfolioCount}
              </p>
            </div>
            <div className="rounded-lg border border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 px-2.5 py-1.5">
              <p className="text-[10px] font-semibold text-rose-700 dark:text-rose-300">Dead / Lost</p>
              <p className="font-bold text-rose-900 dark:text-rose-100 tabular-nums">
                {metrics.lostPortfolioCount}
              </p>
            </div>
          </div>

          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={metrics.stageDistribution}
                layout="vertical"
                margin={{ top: 2, right: 18, left: 6, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                />
                <YAxis
                  type="category"
                  dataKey="stage"
                  width={110}
                  tick={{ fontSize: 11, fill: 'var(--foreground)' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--popover)',
                    borderColor: 'var(--border)',
                    borderRadius: '0.5rem',
                    fontSize: '12px',
                    color: 'var(--popover-foreground)',
                  }}
                  formatter={(value: any, _name: any, props: any) => [
                    `${value} leads (${props?.payload?.pct ?? 0}% · ${formatINR(
                      props?.payload?.value ?? 0,
                    )})`,
                    props?.payload?.fullStage,
                  ]}
                />
                <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                  {metrics.stageDistribution.map((entry) => (
                    <Cell key={entry.stage} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* ROW 4 — BALANCED 3-COLUMN EXECUTIVE ACTION DECK */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
        {/* Col 1: New Added Leads (Emerald/Teal Accent) */}
        <NewAddedLeadsPanel
          leads={execLeads}
          calledLeadIds={calledLeadIds}
          isManager={isManager}
          onDialNewLeads={(windowId) =>
            navigate(`/leads/call-mode?queue=new_uncalled&window=${windowId}`)
          }
          onOpenLeadInCallMode={(leadId) => navigate(`/leads/call-mode?queue=new_uncalled&leadId=${leadId}`)}
          onOpenDossier={(leadId) => setDossierLeadId(leadId)}
          onViewAllInPipeline={() => navigate('/leads/hub')}
        />

        {/* Col 2: Scheduled Leads (Blue/Indigo Accent) */}
        <section
          aria-label="Scheduled Leads"
          className="relative h-[440px] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm"
        >
          <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-blue-500 via-indigo-500 to-sky-500 z-10" />

          {/* Fixed Header */}
          <div className="shrink-0 border-b border-slate-200/80 dark:border-border px-4 pt-3.5 pb-2.5 space-y-2 bg-white dark:bg-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex size-6 items-center justify-center rounded-md bg-blue-50 dark:bg-blue-950/45 text-blue-600 dark:text-blue-400 shrink-0">
                  <AlertTriangle className="size-3.5" />
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-foreground truncate">
                  Scheduled Leads
                </h2>
                <span className="inline-flex items-center rounded-full border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/45 px-2 py-0.5 text-[11px] font-bold text-blue-700 dark:text-blue-300 tabular-nums shrink-0">
                  {filteredCallsQueue.length}
                </span>
              </div>
              <button
                type="button"
                disabled={metrics.scheduledQueue.length === 0}
                onClick={() => navigate('/leads/call-mode?queue=scheduled')}
                className="inline-flex items-center gap-1 rounded-lg bg-primary hover:bg-primary-hover disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-1 text-[11px] font-bold text-primary-foreground shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <PhoneCall className="size-3" />
                Dial Scheduled
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
              {[
                { id: 'all', label: `All Due`, count: metrics.scheduledQueue.length },
                { id: 'overdue', label: `Overdue`, count: metrics.overdueCallsCount },
                { id: 'today', label: `Today`, count: metrics.todayCallsDueCount },
              ].map((pill) => {
                const active = callQueueFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setCallQueueFilter(pill.id as CallQueueFilter)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/50 text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground'
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span className={`tabular-nums ${active ? 'text-blue-100' : 'text-slate-400 dark:text-muted-foreground'}`}>
                      {pill.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-border custom-scrollbar">
            {filteredCallsQueue.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center px-6 py-8 text-center space-y-1.5">
                <CheckCircle2 className="size-7 text-blue-500/70" />
                <p className="text-xs font-semibold text-slate-700 dark:text-foreground">
                  No due callbacks remaining
                </p>
                <p className="text-[11px] text-slate-500 dark:text-muted-foreground max-w-[230px]">
                  Zero overdue or scheduled callbacks in this scope. Launch Call Mode to prospect new leads!
                </p>
              </div>
            ) : (
              filteredCallsQueue.map(({ lead, isOverdue, timeTag, collateralOpens }) => {
                const avail = getDistrictAvailability(lead.state, lead.district);
                const isSnoozing = snoozeLeadId === lead.id;
                return (
                  <div
                    key={lead.id}
                    className="px-4 py-2.5 space-y-1.5 hover:bg-blue-50/40 dark:hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setDossierLeadId(lead.id)}
                        className="text-[13px] font-bold text-slate-900 dark:text-foreground hover:text-primary cursor-pointer text-left truncate"
                        title={lead.firmName}
                      >
                        {lead.firmName}
                      </button>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold whitespace-nowrap ${
                          isOverdue
                            ? 'border-rose-500/35 bg-rose-50/85 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300'
                            : 'border-amber-500/35 bg-amber-50/85 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {timeTag}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-600 dark:text-muted-foreground truncate">
                      <span className="font-mono font-semibold text-slate-800 dark:text-foreground tabular-nums">
                        {lead.phoneNormalized}
                      </span>{' '}
                      · {lead.district && lead.state ? `${lead.district}, ${lead.state}` : 'Location Pending'} ·{' '}
                      <span className="font-mono font-semibold text-slate-800 dark:text-foreground">
                        {formatINR(lead.expectedFirstOrderValue)}
                      </span>
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1 min-w-0">
                        <TerritoryStatusPill availability={avail} compact />
                        {collateralOpens > 0 && (
                          <span className="rounded-full border border-sky-500/35 bg-sky-50/80 dark:bg-sky-950/35 px-1.5 py-0.5 text-[9.5px] font-bold text-sky-700 dark:text-sky-300 whitespace-nowrap">
                            Viewed {collateralOpens}x
                          </span>
                        )}
                      </div>

                      <div className="shrink-0 flex items-center gap-1 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSnoozeLeadId(isSnoozing ? null : lead.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-background px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:text-foreground hover:bg-slate-50 dark:hover:bg-muted cursor-pointer"
                        >
                          <Clock className="size-3" />
                          Snooze
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/leads/call-mode?queue=scheduled&leadId=${lead.id}`)}
                          className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-[10.5px] font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                        >
                          <PhoneCall className="size-3" />
                          Dial
                        </button>
                      </div>
                    </div>

                    {isSnoozing && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/40 p-2 text-[10.5px]">
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickSnooze(
                              lead.id,
                              new Date(Date.now() + 2 * 3_600_000).toISOString(),
                              '+2 Hours',
                            )
                          }
                          className="rounded border border-border bg-background px-2 py-0.5 font-semibold hover:bg-muted cursor-pointer"
                        >
                          +2h
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const tmr = new Date();
                            tmr.setDate(tmr.getDate() + 1);
                            tmr.setHours(11, 0, 0, 0);
                            void handleQuickSnooze(lead.id, tmr.toISOString(), 'Tomorrow 11 AM');
                          }}
                          className="rounded border border-border bg-background px-2 py-0.5 font-semibold hover:bg-muted cursor-pointer"
                        >
                          Tmr 11 AM
                        </button>
                        <input
                          type="datetime-local"
                          value={snoozeCustomIso}
                          onChange={(e) => setSnoozeCustomIso(e.target.value)}
                          className="rounded border border-input bg-background px-1.5 py-0.5 text-[10.5px] max-w-[155px]"
                        />
                        {snoozeCustomIso && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleQuickSnooze(
                                lead.id,
                                new Date(snoozeCustomIso).toISOString(),
                                'Custom Schedule',
                              )
                            }
                            className="rounded bg-primary px-2 py-0.5 font-semibold text-primary-foreground cursor-pointer"
                          >
                            Save
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSnoozeLeadId(null)}
                          className="ml-auto text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Compact Footer */}
          <div className="shrink-0 border-t border-slate-200/80 dark:border-border bg-slate-50/70 dark:bg-muted/30 px-4 py-2 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-muted-foreground tabular-nums truncate">
              {metrics.overdueCallsCount} overdue · {metrics.todayCallsDueCount} due today
            </span>
            <button
              type="button"
              onClick={() => navigate('/leads/call-mode?queue=scheduled')}
              className="font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              Open Scheduled Queue →
            </button>
          </div>
        </section>

        {/* Col 3: Today's Tasks (Amber/Violet Accent) */}
        <section
          aria-label="Today's Tasks"
          className="relative h-[440px] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm lg:col-span-2 xl:col-span-1"
        >
          <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-amber-500 via-orange-500 to-violet-500 z-10" />

          {/* Fixed Header */}
          <div className="shrink-0 border-b border-slate-200/80 dark:border-border px-4 pt-3.5 pb-2.5 space-y-2 bg-white dark:bg-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex size-6 items-center justify-center rounded-md bg-amber-50 dark:bg-amber-950/45 text-amber-600 dark:text-amber-400 shrink-0">
                  <Clock className="size-3.5" />
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-foreground truncate">
                  Today&apos;s Tasks
                </h2>
                <span className="inline-flex items-center rounded-full border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 tabular-nums shrink-0">
                  {myTodayOverdueTasks.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setIsTaskModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300/80 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="size-3" />
                Tag Task
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
              {[
                { id: 'my_tasks', label: 'My Tasks', count: myTodayOverdueTasks.length, icon: Clock },
                { id: 'delegated', label: 'Delegated', count: delegatedTasks.length, icon: Send },
                {
                  id: 'inbox',
                  label: 'Inbox',
                  count: escalationInboxTasks.filter((t) => t.status !== 'Completed').length,
                  icon: Inbox,
                },
              ].map((t) => {
                const Icon = t.icon;
                const active = taskHubTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTaskHubTab(t.id as TaskHubTab)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-violet-600 bg-violet-600 text-white'
                        : 'border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/50 text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground'
                    }`}
                  >
                    <Icon className="size-2.5" />
                    <span>{t.label}</span>
                    <span className={`tabular-nums ${active ? 'text-violet-100' : 'text-slate-400 dark:text-muted-foreground'}`}>
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-border custom-scrollbar">
            {taskHubTab === 'my_tasks' && (
              myTodayOverdueTasks.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center px-6 py-8 text-center space-y-1.5">
                  <CheckCircle2 className="size-7 text-amber-500/70" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-foreground">
                    All caught up!
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-muted-foreground max-w-[230px]">
                    Zero overdue or pending tasks assigned to this scope.
                  </p>
                </div>
              ) : (
                myTodayOverdueTasks.map((task) => {
                  const isOverdue = new Date(task.dueAt).getTime() < Date.now();
                  const isReplying = replyingTaskId === task.id;
                  return (
                    <div
                      key={task.id}
                      className={`px-4 py-2.5 space-y-1.5 ${
                        isOverdue
                          ? 'bg-rose-50/45 dark:bg-rose-950/20'
                          : 'hover:bg-amber-50/35 dark:hover:bg-muted/30'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[13px] font-bold text-slate-900 dark:text-foreground line-clamp-1">
                          {task.title}
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-1.5 py-0 text-[9.5px] font-bold ${PRIORITY_BADGE[task.priority]}`}
                        >
                          {task.priority}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        <span
                          className={`rounded-full border px-1.5 py-0 font-bold ${
                            isOverdue
                              ? 'border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300'
                              : 'border-amber-500/35 bg-amber-50/80 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {isOverdue ? 'Overdue' : 'Due'}{' '}
                          {new Date(task.dueAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {task.entityName && (
                          <button
                            type="button"
                            onClick={() => {
                              if (task.entityType === 'LEAD' && task.entityId) {
                                setDossierLeadId(task.entityId);
                              } else {
                                addToast(`Partner ${task.entityName} (${task.entityPhone || 'Active'})`, 'info');
                              }
                            }}
                            className="rounded border border-slate-200 dark:border-border bg-white dark:bg-background px-1.5 py-0 font-semibold text-primary hover:underline truncate max-w-[140px] cursor-pointer"
                          >
                            {task.entityName}
                          </button>
                        )}
                      </div>

                      <p className="text-[11px] text-slate-600 dark:text-muted-foreground line-clamp-1">
                        {task.description} · <strong>{task.assignedTo}</strong>
                      </p>

                      <div className="flex items-center justify-end gap-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingTaskId(isReplying ? null : task.id);
                            setReplyDraft(task.assigneeResponse || '');
                            setReplyStatus(task.status);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-background px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:text-foreground hover:bg-slate-50 dark:hover:bg-muted cursor-pointer"
                        >
                          <MessageSquareReply className="size-3" />
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMarkTaskDone(task)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10.5px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <CheckCircle2 className="size-3" />
                          Done
                        </button>
                      </div>

                      {isReplying && (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card p-2 text-[11px]">
                          <input
                            type="text"
                            value={replyDraft}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            placeholder="Progress note or reply..."
                            className="flex-1 min-w-[140px] rounded border border-input bg-background px-2 py-1 text-[11px] text-foreground"
                          />
                          <select
                            value={replyStatus}
                            onChange={(e) => setReplyStatus(e.target.value as AcquisitionTaskStatus)}
                            className="rounded border border-input bg-background px-1.5 py-1 text-[10.5px] font-semibold"
                          >
                            <option value="In Progress">In Progress</option>
                            <option value="Replied / Approved">Approved</option>
                            <option value="Completed">Completed</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleSubmitTaskReply(task)}
                            className="rounded bg-primary px-2 py-1 text-[10.5px] font-semibold text-primary-foreground cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )
            )}

            {taskHubTab === 'delegated' && (
              delegatedTasks.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center px-6 py-8 text-center space-y-1.5">
                  <Send className="size-7 text-violet-500/70" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-foreground">
                    No delegated tasks yet
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-muted-foreground max-w-[230px]">
                    Use Tag Task to escalate scheme approvals or handoffs.
                  </p>
                </div>
              ) : (
                delegatedTasks.map((task) => {
                  const isSending = remindingTaskId === task.id;
                  return (
                    <div key={task.id} className="px-4 py-2.5 space-y-1.5 hover:bg-muted/20">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[13px] font-bold text-slate-900 dark:text-foreground line-clamp-1">
                          {task.title}
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-1.5 py-0 text-[9.5px] font-bold ${TASK_STATUS_BADGE[task.status]}`}
                        >
                          {task.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-muted-foreground truncate">
                        To <strong>{task.assignedTo}</strong>
                        {task.entityName ? ` · ${task.entityName}` : ''} ·{' '}
                        {new Date(task.dueAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10.5px] text-muted-foreground truncate italic">
                          {task.assigneeResponse || 'Awaiting response'}
                        </p>
                        {task.status !== 'Completed' && (
                          <button
                            type="button"
                            disabled={isSending}
                            onClick={() => void handleSendReminder(task)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-50/75 dark:bg-amber-950/35 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 hover:opacity-90 cursor-pointer"
                          >
                            <BellRing className="size-2.5" />
                            Remind{task.reminderCount > 0 ? ` (${task.reminderCount})` : ''}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )
            )}

            {taskHubTab === 'inbox' && (
              escalationInboxTasks.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center px-6 py-8 text-center space-y-1.5">
                  <Inbox className="size-7 text-violet-500/70" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-foreground">
                    Escalation inbox is clear
                  </p>
                </div>
              ) : (
                escalationInboxTasks.map((task) => {
                  const isReplying = replyingTaskId === task.id;
                  return (
                    <div key={task.id} className="px-4 py-2.5 space-y-1.5 hover:bg-muted/20">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[13px] font-bold text-slate-900 dark:text-foreground line-clamp-1">
                          {task.title}
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-1.5 py-0 text-[9.5px] font-bold ${TASK_STATUS_BADGE[task.status]}`}
                        >
                          {task.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-muted-foreground truncate">
                        {task.createdBy} → <strong>{task.assignedTo}</strong>
                        {task.entityName ? ` · ${task.entityName}` : ''}
                      </p>
                      {task.assigneeResponse && (
                        <p className="text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300 truncate">
                          Reply: {task.assigneeResponse}
                        </p>
                      )}
                      <div className="flex items-center justify-end gap-1.5">
                        {task.reminderCount > 0 && (
                          <span className="rounded-full border border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 px-1.5 py-0 text-[9.5px] font-bold text-rose-700 dark:text-rose-300">
                            Reminded {task.reminderCount}x
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingTaskId(isReplying ? null : task.id);
                            setReplyDraft(task.assigneeResponse || '');
                            setReplyStatus('Replied / Approved');
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-[10.5px] font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                        >
                          <MessageSquareReply className="size-3" />
                          Reply
                        </button>
                      </div>
                      {isReplying && (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/35 p-2 text-[11px]">
                          <input
                            type="text"
                            value={replyDraft}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            placeholder="Approval decision or update..."
                            className="flex-1 min-w-[140px] rounded border border-input bg-background px-2 py-1 text-[11px] text-foreground"
                          />
                          <select
                            value={replyStatus}
                            onChange={(e) => setReplyStatus(e.target.value as AcquisitionTaskStatus)}
                            className="rounded border border-input bg-background px-1.5 py-1 text-[10.5px] font-semibold"
                          >
                            <option value="In Progress">In Progress</option>
                            <option value="Replied / Approved">Approved</option>
                            <option value="Completed">Completed</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleSubmitTaskReply(task)}
                            className="rounded bg-emerald-600 px-2 py-1 text-[10.5px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                          >
                            Sync
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )
            )}
          </div>

          {/* Compact Footer */}
          <div className="shrink-0 border-t border-slate-200/80 dark:border-border bg-slate-50/70 dark:bg-muted/30 px-4 py-2 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-muted-foreground tabular-nums truncate">
              {myTodayOverdueTasks.length} open · {delegatedTasks.length} delegated
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setIsTaskModalOpen(true)}
                className="font-semibold text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                + Tag Task
              </button>
              <button
                type="button"
                onClick={() => navigate('/leads/tasks')}
                className="font-semibold text-violet-700 dark:text-violet-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                View All Tasks →
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* ROW 5 — EXECUTIVE LEADERBOARD, MONOPOLY HOLDS & COLLATERAL ALERTS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Executive Leaderboard / Personal Pace */}
        <section
          className={`card-base overflow-hidden flex flex-col ${
            metrics.monopolyHolds.length > 0 || metrics.collateralAlerts.length > 0
              ? 'lg:col-span-2'
              : 'lg:col-span-3'
          }`}
        >
          <div className="border-b border-border px-5 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-foreground">
                {effectiveExecScope === 'ALL' ? 'Executive Leaderboard' : `${effectiveExecScope} Pace`}
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-muted-foreground">Monthly Quota</span>
          </div>

          {effectiveExecScope === 'ALL' ? (
            <div className="divide-y divide-border">
              {metrics.execLeaderboard.map((row) => (
                <div key={row.exec} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-foreground">{row.exec}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.assigned} leads · {row.connectRate}% connect · {row.holds} holds
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {row.convertedCount} Won · {row.attainmentPct}%
                    </span>
                    <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                      Avg SLA: {row.avgSla !== null ? `${row.avgSla}m` : '—'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 text-xs">
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-foreground">Personal Quota Attainment</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    {personalRow.attainmentPct}%
                  </span>
                </div>
                <p className="text-muted-foreground">
                  {personalRow.convertedCount} partners converted · {personalRow.connectRate}% call connect rate · Avg first-touch SLA:{' '}
                  {personalRow.avgSla !== null ? `${personalRow.avgSla}m` : '—'}
                </p>
              </div>
            </div>
          )}
        </section>

        {(metrics.monopolyHolds.length > 0 || metrics.collateralAlerts.length > 0) && (
          <section className="card-base overflow-hidden flex flex-col divide-y divide-border">
            {metrics.monopolyHolds.length > 0 && (
              <div className="bg-amber-50/55 dark:bg-amber-950/25 p-4 space-y-2 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Active 72h Monopoly Holds ({metrics.monopolyHolds.length})
                </p>
                {metrics.monopolyHolds.map((l) => {
                  const hold = getMonopolyHoldStatus(l);
                  return (
                    <div key={l.id} className="flex items-center justify-between text-xs gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/leads/call-mode?leadId=${l.id}`)}
                        className="font-medium text-foreground hover:text-primary truncate text-left cursor-pointer"
                      >
                        {l.district}, {l.state} ({l.firmName})
                      </button>
                      <span className="shrink-0 font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                        {hold.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {metrics.collateralAlerts.length > 0 && (
              <div className="bg-sky-50/55 dark:bg-sky-950/25 p-4 space-y-2 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300 flex items-center gap-1">
                  <Sparkles className="size-3" /> Live Collateral Viewed Alerts
                </p>
                {metrics.collateralAlerts.map(({ event, lead, collateral }) => (
                  <div key={event.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-foreground">
                      <strong>{lead.firmName}</strong> opened {collateral?.title || 'Collateral'} ({event.openCount}x)
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/leads/call-mode?leadId=${lead.id}`)}
                      className="shrink-0 font-bold text-primary hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Dial Now →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Team Lead / Sales Manager Dual-Access Special Rate & Scheme Approvals Queue */}
      {isManager && <RateApprovalsQueuePanel compact />}

      <AddLeadDrawer
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onOpenExistingLead={(id) => setDossierLeadId(id)}
      />
      <CreateAndTagTaskModal
        isOpen={isTaskModalOpen}
        onClose={() => setIsTaskModalOpen(false)}
        defaultCreator={activeActorForTasks}
      />
      <LeadDossierDrawer
        leadId={dossierLeadId}
        onClose={() => setDossierLeadId(null)}
        onOpenConvert={(lead) => setConvertLead(lead)}
      />
      <ConvertLeadWizardModal
        lead={convertLead}
        isOpen={Boolean(convertLead)}
        onClose={() => setConvertLead(null)}
      />
    </div>
  );
};

export default AcquisitionDashboardPage;
