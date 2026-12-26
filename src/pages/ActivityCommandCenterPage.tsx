import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import { useLeads } from '../contexts/LeadsContext';
import { useToast } from '../contexts/ToastContext';
import { insertCrmNotification } from '../services/smartTasksApi';
import {
  addCoachingLog,
  DEFAULT_ACTIVITY_SETTINGS,
  fetchActivitySettings,
  fetchCoachingLogs,
  fetchExecActivityOverrides,
  formatDurationShort,
  formatIstTime,
  getIstDateKey,
  getIstDayBoundsUtc,
  mapActivityEvent,
  saveActivitySettings,
  saveExecActivityOverride,
  type ActivityActionType,
  type ActivityCoachingEntry,
  type ActivitySettings,
  type ActivityWorkspace,
  type CrmActivityEvent,
  type ExecutiveActivityOverride,
  type ExecutiveDayStatus,
} from '../services/activityLogger';
import {
  buildHourlyHeatmap,
  buildLocalFallbackEodBrief,
  buildTimelineWithGaps,
  computeExecutiveScoreboard,
  HEATMAP_HOURS,
  matchesTimelineFilter,
  mergeHybridActivityEvents,
  type ExecutiveScoreboardRow,
  type IntegrityFlag,
  type TimelineFilter,
} from '../lib/activityAnalytics';
import { formatINR } from '../lib/currencyFormat';
import {
  formatCleanLocation,
  formatOwnerShortName,
  formatPartnerDisplayName,
  getPartnerMonogram,
} from '../lib/partnerDisplay';
import MarkdownRenderer from '../components/ui/MarkdownRenderer';

type DatePreset = 'today' | 'yesterday' | '7d' | 'custom';
type SortKey = 'score' | 'calls' | 'connect' | 'value' | 'idle';
type TimelineSignal = 'payment' | 'quality' | 'order' | null;

function detectTimelineSignal(ev: CrmActivityEvent): TimelineSignal {
  const txt = `${ev.summaryText || ''} ${ev.outcome || ''}`.toLowerCase();
  if (/(wrong batch|batch|damaged|leak|short expiry|near expiry|expired|complaint|return|breakage)/.test(txt)) {
    return 'quality';
  }
  if (
    ev.actionType === 'payment_committed' ||
    /(payment|neft|utr|rtgs|cheque|upi|will pay|make.*pay|clear.*bal|dues|till monday|till \d+)/.test(txt)
  ) {
    return 'payment';
  }
  if (
    ev.actionType === 'order_booked' ||
    ev.actionType === 'proforma_generated' ||
    /(repeat order|proforma|dispatch|stock|rate list|price list|quote)/.test(txt)
  ) {
    return 'order';
  }
  return null;
}

function cleanDistrictState(raw?: string | null): string {
  if (!raw) return '';
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return formatCleanLocation(parts[0], parts[0], parts[1]);
  return formatCleanLocation(parts[0], parts[0], '');
}

const ACTION_BADGE_MAP: Record<ActivityActionType, { label: string; cls: string }> = {
  call_logged: {
    label: 'Call',
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
  },
  remark_added: {
    label: 'Remark',
    cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  whatsapp_sent: {
    label: 'WhatsApp',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  proforma_generated: {
    label: 'Proforma',
    cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
  },
  price_list_shared: {
    label: 'Quote / Price List',
    cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800',
  },
  order_booked: {
    label: 'Order Booked',
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700',
  },
  payment_committed: {
    label: 'Payment Promised',
    cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
  lead_stage_changed: {
    label: 'Stage Move',
    cls: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800',
  },
  task_completed: {
    label: 'Task Done',
    cls: 'bg-green-50 text-green-700 border-green-200 dark:bg-green-950/50 dark:text-green-300 dark:border-green-800',
  },
  task_created: {
    label: 'Task Created',
    cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  call_scheduled: {
    label: 'Scheduled Call',
    cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  },
  monopoly_checked: {
    label: 'Territory Check',
    cls: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
  },
};

function offsetIstDate(daysAgo: number): string {
  const dt = new Date(Date.now() - daysAgo * 86_400_000);
  return getIstDateKey(dt);
}

function heatCellClass(count: number, isLunch: boolean): string {
  if (count === 0) {
    return isLunch
      ? 'bg-slate-100/80 dark:bg-slate-800/40 text-slate-400 border-dashed border-slate-300 dark:border-slate-700'
      : 'bg-slate-50 dark:bg-slate-900/50 text-slate-300 dark:text-slate-600 border-slate-200/70 dark:border-slate-800';
  }
  if (count <= 2) return 'bg-[#DCE7FE] text-[#1E3A5F] border-[#BFD6FA] dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800';
  if (count <= 5) return 'bg-[#93C5FD]/60 text-[#0B1E3D] border-[#60A5FA]/60 dark:bg-blue-800/60 dark:text-white dark:border-blue-700';
  if (count <= 10) return 'bg-[#1E3A5F] text-white border-[#1E3A5F] dark:bg-emerald-700 dark:border-emerald-600';
  return 'bg-[#0F6B54] text-white border-[#0F6B54] dark:bg-emerald-500 dark:text-slate-950 dark:border-emerald-400';
}

export const ActivityCommandCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, userDisplayName, enterpriseRole, userRole } = useAuth();
  const { customers } = useApp();
  const { leads } = useLeads();
  const { addToast } = useToast();

  const isSuperAdmin =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    enterpriseRole === 'super_admin' ||
    userRole === 'admin';

  const todayKey = useMemo(() => getIstDateKey(), []);
  const [datePreset, setDatePreset] = useState<DatePreset>('today');
  const [customDate, setCustomDate] = useState<string>(todayKey);
  const [workspaceFilter, setWorkspaceFilter] = useState<'all' | 'partner_crm' | 'leads_acquisition'>('all');
  const [selectedExecKey, setSelectedExecKey] = useState<string>('all');
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>('all');
  const [signalFilter, setSignalFilter] = useState<'all' | 'payment' | 'quality' | 'order'>('all');
  const [timelineSearch, setTimelineSearch] = useState('');
  const [heatmapMode, setHeatmapMode] = useState<'calls' | 'all'>('calls');
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [timelineOrder, setTimelineOrder] = useState<'newest' | 'oldest'>('newest');
  const [sortKey, setSortKey] = useState<SortKey>('score');

  const [settings, setSettings] = useState<ActivitySettings>(DEFAULT_ACTIVITY_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<ActivitySettings>(DEFAULT_ACTIVITY_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Phase 10B: Per-executive overrides, Coaching log & Weekly Trend
  const [overrides, setOverrides] = useState<ExecutiveActivityOverride[]>([]);
  const [coachingLogs, setCoachingLogs] = useState<ActivityCoachingEntry[]>([]);
  const [weeklyTrend, setWeeklyTrend] = useState<{
    curCalls: number;
    prevCalls: number;
    deltaPct: number | null;
  } | null>(null);
  const [overrideTargetRow, setOverrideTargetRow] = useState<ExecutiveScoreboardRow | null>(null);
  const [overrideDraftStatus, setOverrideDraftStatus] = useState<ExecutiveDayStatus>('active');
  const [overrideDraftTarget, setOverrideDraftTarget] = useState<string>('');
  const [overrideDraftNote, setOverrideDraftNote] = useState<string>('');
  const [savingOverride, setSavingOverride] = useState(false);

  const [rawEvents, setRawEvents] = useState<CrmActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date>(new Date());

  // AI Daily Audit Brief
  const [briefOpen, setBriefOpen] = useState(false);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefMarkdown, setBriefMarkdown] = useState('');
  const [briefSource, setBriefSource] = useState<'ai' | 'local'>('ai');

  // Inline Nudge / Mark Coached popovers
  const [nudgeEventId, setNudgeEventId] = useState<string | null>(null);
  const [nudgeText, setNudgeText] = useState('');
  const [sendingNudge, setSendingNudge] = useState(false);
  const [coachEventId, setCoachEventId] = useState<string | null>(null);
  const [coachText, setCoachText] = useState('');
  const [savingCoach, setSavingCoach] = useState(false);

  const { startDateKey, endDateKey, displayDateLabel } = useMemo(() => {
    if (datePreset === 'today') return { startDateKey: todayKey, endDateKey: todayKey, displayDateLabel: `Today (${todayKey})` };
    if (datePreset === 'yesterday') {
      const y = offsetIstDate(1);
      return { startDateKey: y, endDateKey: y, displayDateLabel: `Yesterday (${y})` };
    }
    if (datePreset === '7d') {
      const s = offsetIstDate(6);
      return { startDateKey: s, endDateKey: todayKey, displayDateLabel: `Last 7 Days (${s} → ${todayKey})` };
    }
    return { startDateKey: customDate, endDateKey: customDate, displayDateLabel: customDate };
  }, [datePreset, customDate, todayKey]);

  const isViewingToday = datePreset === 'today';

  const loadSettings = useCallback(async () => {
    const [s, ov, cl] = await Promise.all([
      fetchActivitySettings(),
      fetchExecActivityOverrides(),
      fetchCoachingLogs(),
    ]);
    setSettings(s);
    setSettingsDraft(s);
    setOverrides(ov);
    setCoachingLogs(cl);
  }, []);

  const loadWeeklyTrend = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    try {
      const curStart = getIstDayBoundsUtc(offsetIstDate(6)).startIso;
      const curEnd = getIstDayBoundsUtc(todayKey).endIso;
      const prevStart = getIstDayBoundsUtc(offsetIstDate(13)).startIso;
      const prevEnd = getIstDayBoundsUtc(offsetIstDate(7)).endIso;
      const [cRem, cLead, pRem, pLead] = await Promise.allSettled([
        supabase.from('remarks').select('id', { count: 'exact', head: true }).gte('timestamp', curStart).lte('timestamp', curEnd),
        supabase.from('lead_activities').select('id', { count: 'exact', head: true }).gte('created_at', curStart).lte('created_at', curEnd),
        supabase.from('remarks').select('id', { count: 'exact', head: true }).gte('timestamp', prevStart).lte('timestamp', prevEnd),
        supabase.from('lead_activities').select('id', { count: 'exact', head: true }).gte('created_at', prevStart).lte('created_at', prevEnd),
      ]);
      const curCalls =
        (cRem.status === 'fulfilled' ? cRem.value.count || 0 : 0) +
        (cLead.status === 'fulfilled' ? cLead.value.count || 0 : 0);
      const prevCalls =
        (pRem.status === 'fulfilled' ? pRem.value.count || 0 : 0) +
        (pLead.status === 'fulfilled' ? pLead.value.count || 0 : 0);
      const deltaPct = prevCalls > 0 ? Math.round(((curCalls - prevCalls) / prevCalls) * 100) : null;
      setWeeklyTrend({ curCalls, prevCalls, deltaPct });
    } catch {
      // Non-blocking
    }
  }, [todayKey]);

  const loadHybridEvents = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setRawEvents([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const startIso = getIstDayBoundsUtc(startDateKey).startIso;
      const endIso = getIstDayBoundsUtc(endDateKey).endIso;

      const customerNameById = new Map<string, { name: string; loc: string }>();
      for (const c of customers) {
        customerNameById.set(c.id, {
          name: c.firmName || c.name,
          loc: [c.district, c.state].filter(Boolean).join(', '),
        });
      }
      const leadNameById = new Map<string, { name: string; loc: string }>();
      for (const l of leads) {
        leadNameById.set(l.id, {
          name: l.firmName,
          loc: [l.district, l.state].filter(Boolean).join(', '),
        });
      }

      const [ledgerRes, remarksRes, leadActsRes, tasksRes] = await Promise.allSettled([
        supabase
          .from('crm_activity_events')
          .select('*')
          .gte('created_at', startIso)
          .lte('created_at', endIso)
          .order('created_at', { ascending: false })
          .limit(1500),
        supabase
          .from('remarks')
          .select('id, customer_id, remark, timestamp, user')
          .gte('timestamp', startIso)
          .lte('timestamp', endIso)
          .order('timestamp', { ascending: false })
          .limit(800),
        supabase
          .from('lead_activities')
          .select('id, lead_id, activity_type, outcome, notes, performed_by, duration_seconds, is_connected, created_at')
          .gte('created_at', startIso)
          .lte('created_at', endIso)
          .order('created_at', { ascending: false })
          .limit(800),
        supabase
          .from('tasks')
          .select('id, title, task, customer_id, lead_id, entity_name, customer_name, completed, completed_at, assigned_to_name, created_by_name, due_date')
          .or(`and(completed_at.gte.${startIso},completed_at.lte.${endIso}),and(due_date.gte.${startIso},due_date.lte.${endIso})`)
          .limit(500),
      ]);

      const ledgerEvents: CrmActivityEvent[] =
        ledgerRes.status === 'fulfilled' && Array.isArray(ledgerRes.value.data)
          ? ledgerRes.value.data.map(mapActivityEvent)
          : [];

      const legacyEvents: CrmActivityEvent[] = [];

      if (remarksRes.status === 'fulfilled' && Array.isArray(remarksRes.value.data)) {
        for (const r of remarksRes.value.data as any[]) {
          const info = customerNameById.get(r.customer_id);
          const body = String(r.remark || '').trim();
          const channelMatch = /Channel:([^\s|]+)/i.exec(body);
          const outcomeMatch = /Outcome:([^|\]]+)/i.exec(body);
          const execMatch = /Exec:([^|\]]+)/i.exec(body);
          const ch = (channelMatch?.[1] || '').toLowerCase();
          const actionType: ActivityActionType = ch.includes('whatsapp')
            ? 'whatsapp_sent'
            : 'call_logged';
          const cleanBody = body.replace(/^\[[^\]]+\]\s*/, '');
          legacyEvents.push({
            id: `rem-${r.id}`,
            userId: null,
            userEmail: null,
            userName: (execMatch?.[1] || r.user || 'Partner Team').trim(),
            workspace: 'partner_crm',
            actionType,
            entityType: 'customer',
            entityId: r.customer_id,
            entityName: info?.name || 'Partner Account',
            districtState: info?.loc || null,
            outcome: outcomeMatch?.[1]?.trim() || 'Connected',
            summaryText: cleanBody,
            metadata: {
              remark_length: cleanBody.length,
              is_connected: !/(no\s*answer|busy|switched\s*off|not\s*reachable)/i.test(outcomeMatch?.[1] || ''),
            },
            createdAt: r.timestamp,
            source: 'remark',
          });
        }
      }

      if (leadActsRes.status === 'fulfilled' && Array.isArray(leadActsRes.value.data)) {
        for (const a of leadActsRes.value.data as any[]) {
          const info = leadNameById.get(a.lead_id);
          const at = String(a.activity_type || '');
          const actionType: ActivityActionType = /whatsapp/i.test(at)
            ? 'whatsapp_sent'
            : /proforma|price list/i.test(at)
              ? 'price_list_shared'
              : /stage/i.test(at)
                ? 'lead_stage_changed'
                : 'call_logged';
          legacyEvents.push({
            id: `la-${a.id}`,
            userId: null,
            userEmail: null,
            userName: a.performed_by || 'Growth Team',
            workspace: 'leads_acquisition',
            actionType,
            entityType: 'lead',
            entityId: a.lead_id,
            entityName: info?.name || 'Lead Prospect',
            districtState: info?.loc || null,
            outcome: a.outcome || at,
            summaryText: a.notes || a.outcome || at,
            metadata: {
              is_connected: Boolean(a.is_connected),
              dwell_seconds: Number(a.duration_seconds) || undefined,
              remark_length: (a.notes || '').length,
            },
            createdAt: a.created_at,
            source: 'lead_activity',
          });
        }
      }

      if (tasksRes.status === 'fulfilled' && Array.isArray(tasksRes.value.data)) {
        for (const t of tasksRes.value.data as any[]) {
          if (!t.completed || !t.completed_at) continue;
          const ws: ActivityWorkspace = t.lead_id ? 'leads_acquisition' : 'partner_crm';
          legacyEvents.push({
            id: `task-${t.id}`,
            userId: null,
            userEmail: null,
            userName: t.assigned_to_name || t.created_by_name || 'Team',
            workspace: ws,
            actionType: 'task_completed',
            entityType: t.customer_id ? 'customer' : t.lead_id ? 'lead' : 'task',
            entityId: t.customer_id || t.lead_id || t.id,
            entityName: t.entity_name || t.customer_name || t.title || 'Task',
            districtState: null,
            outcome: 'Completed',
            summaryText: t.title || t.task,
            metadata: {},
            createdAt: t.completed_at,
            source: 'task',
          });
        }
      }

      const merged = mergeHybridActivityEvents(ledgerEvents, legacyEvents);
      setRawEvents(merged);
      setLastUpdatedAt(new Date());
    } catch (err) {
      console.error('[Activity Command Center] Load error:', err);
    } finally {
      setLoading(false);
    }
  }, [startDateKey, endDateKey, customers, leads]);

  useEffect(() => {
    void loadSettings();
    void loadWeeklyTrend();
  }, [loadSettings, loadWeeklyTrend]);

  useEffect(() => {
    void loadHybridEvents();
  }, [loadHybridEvents]);

  // Realtime live push when viewing Today
  useEffect(() => {
    if (!isViewingToday || !isSupabaseConfigured) return undefined;
    const channel = supabase
      .channel('phase10-activity-live')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'crm_activity_events' },
        (payload) => {
          if (payload?.new) {
            const ev = mapActivityEvent(payload.new);
            setRawEvents((prev) => [ev, ...prev.filter((x) => x.id !== ev.id)]);
            setLastUpdatedAt(new Date());
          }
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isViewingToday]);

  const workspaceFilteredEvents = useMemo(() => {
    if (workspaceFilter === 'all') return rawEvents;
    return rawEvents.filter((e) => e.workspace === workspaceFilter);
  }, [rawEvents, workspaceFilter]);

  const activeOverrideDateKey = useMemo(
    () => (datePreset === '7d' ? undefined : datePreset === 'custom' ? customDate : startDateKey),
    [datePreset, customDate, startDateKey],
  );

  const scoreboardRows = useMemo(() => {
    const base = computeExecutiveScoreboard(
      workspaceFilteredEvents,
      settings,
      isViewingToday,
      overrides,
      activeOverrideDateKey,
    );
    return [...base].sort((a, b) => {
      if (sortKey === 'score') return b.disciplineScore - a.disciplineScore || b.callsLogged - a.callsLogged;
      if (sortKey === 'connect') return b.connectPct - a.connectPct;
      if (sortKey === 'value') return b.commercialValueInr - a.commercialValueInr;
      if (sortKey === 'idle') return b.longestIdleGapMins - a.longestIdleGapMins;
      return b.callsLogged - a.callsLogged;
    });
  }, [workspaceFilteredEvents, settings, isViewingToday, overrides, activeOverrideDateKey, sortKey]);

  const latestCoachingByEventId = useMemo(() => {
    const map = new Map<string, ActivityCoachingEntry>();
    for (const c of coachingLogs) {
      if (!map.has(c.eventId)) map.set(c.eventId, c);
    }
    return map;
  }, [coachingLogs]);

  const heatmapRows = useMemo(
    () => buildHourlyHeatmap(scoreboardRows, heatmapMode),
    [scoreboardRows, heatmapMode],
  );

  const heatmapColTotals = useMemo(() => {
    const totals: Record<number, number> = {};
    let grand = 0;
    for (const h of HEATMAP_HOURS) {
      totals[h] = heatmapRows.reduce((s, r) => s + (r.countsByHour[h] || 0), 0);
      grand += totals[h];
    }
    return { totals, grand };
  }, [heatmapRows]);

  const displayedScoreboardRows = useMemo(() => {
    if (!alertsOnly) return scoreboardRows;
    return scoreboardRows.filter(
      (r) => !r.integrityFlags.every((f) => f === 'Clean' || f === 'On Leave' || f === 'Field Visit'),
    );
  }, [scoreboardRows, alertsOnly]);

  // Team KPI Aggregates
  const teamKpis = useMemo(() => {
    const totalCalls = scoreboardRows.reduce((s, r) => s + r.callsLogged, 0);
    const totalConn = scoreboardRows.reduce((s, r) => s + r.connectedCalls, 0);
    const totalUnans = scoreboardRows.reduce((s, r) => s + r.unansweredCalls, 0);
    const totalTarget = Math.max(1, scoreboardRows.length) * settings.dailyCallTarget * (datePreset === '7d' ? 7 : 1);
    const totalVal = scoreboardRows.reduce((s, r) => s + r.commercialValueInr, 0);
    const totalQuotes = scoreboardRows.reduce((s, r) => s + r.proformaCount + r.orderCount, 0);
    const schedCleared = scoreboardRows.reduce((s, r) => s + r.scheduledCleared, 0);
    const alertReps = scoreboardRows.filter(
      (r) => !r.integrityFlags.every((f) => f === 'Clean' || f === 'On Leave' || f === 'Field Visit'),
    ).length;
    return {
      totalCalls,
      totalConn,
      totalUnans,
      totalTarget,
      targetPct: Math.min(100, Math.round((totalCalls / totalTarget) * 100)),
      connectPct: totalCalls > 0 ? Math.round((totalConn / totalCalls) * 100) : 0,
      totalVal,
      totalQuotes,
      schedCleared,
      alertReps,
    };
  }, [scoreboardRows, settings.dailyCallTarget, datePreset]);

  // Zone C filtered timeline
  const timelineEntries = useMemo(() => {
    let evs = workspaceFilteredEvents;
    if (selectedExecKey !== 'all') {
      const targetRow = scoreboardRows.find((r) => r.key === selectedExecKey);
      if (targetRow) {
        evs = targetRow.events;
      }
    }
    if (selectedHour !== null) {
      evs = evs.filter((ev) => {
        const dt = new Date(ev.createdAt);
        const hrParts = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          hour12: false,
        }).format(dt);
        const hr = Number(hrParts) === 24 ? 0 : Number(hrParts);
        return hr === selectedHour;
      });
    }
    evs = evs.filter((ev) => matchesTimelineFilter(ev, timelineFilter));
    if (signalFilter !== 'all') {
      evs = evs.filter((ev) => detectTimelineSignal(ev) === signalFilter);
    }
    const q = timelineSearch.trim().toLowerCase();
    if (q) {
      evs = evs.filter((ev) =>
        `${ev.entityName || ''} ${ev.districtState || ''} ${ev.userName} ${ev.summaryText || ''} ${ev.outcome || ''}`
          .toLowerCase()
          .includes(q),
      );
    }
    const showGaps = selectedExecKey !== 'all' && datePreset !== '7d';
    return buildTimelineWithGaps(evs, settings, timelineOrder, showGaps);
  }, [workspaceFilteredEvents, selectedExecKey, scoreboardRows, selectedHour, timelineFilter, signalFilter, timelineSearch, settings, timelineOrder, datePreset]);

  const timelineSignalCounts = useMemo(() => {
    let payment = 0;
    let quality = 0;
    let order = 0;
    for (const ev of workspaceFilteredEvents) {
      const sig = detectTimelineSignal(ev);
      if (sig === 'payment') payment += 1;
      else if (sig === 'quality') quality += 1;
      else if (sig === 'order') order += 1;
    }
    return { payment, quality, order };
  }, [workspaceFilteredEvents]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    const res = await saveActivitySettings(settingsDraft);
    setSavingSettings(false);
    if (res.ok) {
      setSettings(settingsDraft);
      setSettingsOpen(false);
      addToast('Activity benchmarks saved live!', 'success');
    } else {
      setSettings(settingsDraft);
      setSettingsOpen(false);
      addToast(`Applied locally (run Phase 10 SQL migration to persist: ${res.error}).`, 'info');
    }
  };

  const handleGenerateBrief = async () => {
    setBriefOpen(true);
    setBriefLoading(true);
    setBriefMarkdown('');

    const anomalies = scoreboardRows
      .filter((r) => !r.integrityFlags.every((f) => f === 'Clean' || f === 'On Leave' || f === 'Field Visit'))
      .map((r) => `${r.userName}: ${r.integrityFlags.join(', ')} (Max idle: ${r.longestIdleGapMins}m)`);

    const executivesSummary = scoreboardRows.map((r) => ({
      name: r.userName,
      disciplineScore: r.disciplineScore,
      scoreBreakdown: r.scoreBreakdown,
      dayStatus: r.dayStatus,
      calls: r.callsLogged,
      uniqueAccountsTouched: r.uniqueAccountsTouched,
      repeatDialCount: r.repeatDialCount,
      target: r.targetCalls,
      connected: r.connectedCalls,
      connectPct: r.connectPct,
      whatsapp: r.whatsappCount,
      quotesProformas: r.proformaCount,
      orders: r.orderCount,
      paymentPromisedInr: r.paymentPromisedInr,
      tasksCompleted: r.tasksCompleted,
      firstActionIst: r.firstActionIso ? formatIstTime(r.firstActionIso) : null,
      lastActionIst: r.lastActionIso ? formatIstTime(r.lastActionIso) : null,
      longestIdleGapMins: r.longestIdleGapMins,
      flags: r.integrityFlags,
    }));

    try {
      const { data, error } = await supabase.functions.invoke('ai-remark-parser', {
        body: {
          action: 'activity_eod_brief',
          dateIst: displayDateLabel,
          benchmarks: {
            workStartIst: settings.workStartIst,
            workEndIst: settings.workEndIst,
            dailyCallTarget: settings.dailyCallTarget,
            idleGapMinutes: settings.idleGapMinutes,
          },
          executivesSummary,
          anomalies,
        },
      });
      if (error || !data?.brief) {
        setBriefSource('local');
        setBriefMarkdown(buildLocalFallbackEodBrief(displayDateLabel, scoreboardRows, settings));
      } else {
        setBriefSource('ai');
        setBriefMarkdown(data.brief);
      }
    } catch {
      setBriefSource('local');
      setBriefMarkdown(buildLocalFallbackEodBrief(displayDateLabel, scoreboardRows, settings));
    } finally {
      setBriefLoading(false);
    }
  };

  const handleSendNudge = async (ev: CrmActivityEvent) => {
    if (!nudgeText.trim() || !ev.userId) {
      addToast('Missing executive user ID (works on newly logged events).', 'info');
      return;
    }
    setSendingNudge(true);
    const actionUrl =
      ev.entityType === 'customer' && ev.entityId
        ? `/call-mode?customerId=${ev.entityId}`
        : ev.entityType === 'lead' && ev.entityId
          ? `/leads/call-mode?leadId=${ev.entityId}`
          : '/tasks';
    const inserted = await insertCrmNotification({
      recipientUserId: ev.userId,
      senderUserId: user?.id || null,
      senderName: userDisplayName || 'Management',
      type: 'task_nudge',
      priority: 'High',
      title: `Coaching Note: ${ev.entityName || 'Follow-Up'}`,
      message: nudgeText.trim(),
      workspace: ev.workspace === 'leads_acquisition' ? 'leads_acquisition' : 'partner_crm',
      entityType: ev.entityType === 'customer' || ev.entityType === 'lead' ? ev.entityType : 'task',
      entityId: ev.entityId,
      actionUrl,
    });
    setSendingNudge(false);
    setNudgeEventId(null);
    setNudgeText('');
    if (inserted) {
      addToast(`Coaching alert pushed live to ${ev.userName}!`, 'success');
    } else {
      addToast('Could not push alert — check Phase 9A notifications table.', 'error');
    }
  };

  const openOverrideModal = (row: ExecutiveScoreboardRow) => {
    const dateMatch = activeOverrideDateKey
      ? overrides.find((o) => o.userKey === row.key && o.dateIst === activeOverrideDateKey)
      : undefined;
    const defMatch = overrides.find((o) => o.userKey === row.key && !o.dateIst);
    setOverrideTargetRow(row);
    setOverrideDraftStatus(dateMatch?.dayStatus || 'active');
    setOverrideDraftTarget(
      dateMatch?.customCallTarget
        ? String(dateMatch.customCallTarget)
        : defMatch?.customCallTarget
          ? String(defMatch.customCallTarget)
          : '',
    );
    setOverrideDraftNote(dateMatch?.note || defMatch?.note || '');
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTargetRow) return;
    setSavingOverride(true);
    const parsedTarget = overrideDraftTarget.trim() ? Math.max(5, Math.min(300, Number(overrideDraftTarget) || 50)) : null;
    const saved = await saveExecActivityOverride({
      userKey: overrideTargetRow.key,
      userName: overrideTargetRow.userName,
      dateIst: activeOverrideDateKey || null,
      customCallTarget: parsedTarget,
      dayStatus: activeOverrideDateKey ? overrideDraftStatus : 'active',
      note: overrideDraftNote.trim() || null,
    });
    setOverrides((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
    setSavingOverride(false);
    setOverrideTargetRow(null);
    addToast(`Saved status & target for ${overrideTargetRow.userName}.`, 'success');
  };

  const handleMarkCoached = async (ev: CrmActivityEvent) => {
    if (!coachText.trim()) return;
    setSavingCoach(true);
    const saved = await addCoachingLog({
      eventId: ev.id,
      executiveUserId: ev.userId,
      executiveName: ev.userName,
      coachedById: user?.id || null,
      coachedByName: userDisplayName || 'Management',
      note: coachText.trim(),
    });
    setCoachingLogs((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
    setSavingCoach(false);
    setCoachEventId(null);
    setCoachText('');
    addToast(`Marked coached for ${ev.userName}.`, 'success');
  };

  const handleExportCsv = () => {
    if (!isSuperAdmin || scoreboardRows.length === 0) return;
    const headers = [
      'Executive',
      'Discipline Score',
      'Day Status',
      'First Action (IST)',
      'Last Action (IST)',
      'Max Idle Gap (min)',
      'Calls Logged',
      'Unique Accounts',
      'Repeat Dials',
      'Target',
      'Connected',
      'Connect %',
      'WhatsApp',
      'Quotes/Proformas',
      'Orders',
      'Payment Promised (INR)',
      'Tasks Completed',
      'Integrity Flags',
    ];
    const lines = scoreboardRows.map((r) =>
      [
        `"${r.userName.replace(/"/g, '""')}"`,
        r.disciplineScore,
        r.dayStatus,
        `"${r.firstActionIso ? formatIstTime(r.firstActionIso) : ''}"`,
        `"${r.lastActionIso ? formatIstTime(r.lastActionIso) : ''}"`,
        r.longestIdleGapMins,
        r.callsLogged,
        r.uniqueAccountsTouched,
        r.repeatDialCount,
        r.targetCalls,
        r.connectedCalls,
        r.connectPct,
        r.whatsappCount,
        r.proformaCount,
        r.orderCount,
        r.paymentPromisedInr,
        r.tasksCompleted,
        `"${r.integrityFlags.join('; ')}"`,
      ].join(','),
    );
    const blob = new Blob([`\uFEFF${[headers.join(','), ...lines].join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `madrosc_activity_scoreboard_${startDateKey}.csv`;
    link.click();
    addToast('Exported Activity Scoreboard CSV.', 'success');
  };

  const renderIntegrityPills = (flags: IntegrityFlag[]) => {
    if (flags.length === 1 && flags[0] === 'Clean') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="size-3" />
          Clean
        </span>
      );
    }
    return (
      <div className="flex flex-wrap gap-1">
        {flags.map((f) => {
          if (f === 'On Leave' || f === 'Field Visit') {
            return (
              <span
                key={f}
                className="inline-flex items-center gap-1 rounded-full border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300 whitespace-nowrap"
              >
                {f}
              </span>
            );
          }
          const isRepeat = f === 'Repeat Dial';
          return (
            <span
              key={f}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                isRepeat
                  ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
              }`}
            >
              <AlertTriangle className="size-2.5" />
              {f}
            </span>
          );
        })}
      </div>
    );
  };

  const focusedExecName =
    selectedExecKey !== 'all'
      ? scoreboardRows.find((r) => r.key === selectedExecKey)?.userName || 'Executive'
      : null;

  return (
    <div className="w-full max-w-full min-w-0 space-y-4 pb-20">
      {/* Top Sticky 48px Executive Command Ribbon */}
      <div className="sticky top-0 z-30 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 pr-2 border-r border-slate-200 dark:border-slate-700">
            <Activity className="size-4 text-[#0F6B54] dark:text-emerald-400" />
            <h1 className="text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">
              Activity Monitor
            </h1>
            {isViewingToday && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            )}
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px] font-semibold">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: '7d', label: 'Last 7d' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDatePreset(p.id)}
                className={`rounded-md px-2 py-1 cursor-pointer ${
                  datePreset === p.id
                    ? 'bg-[#1E3A5F] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-300 hover:text-foreground'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Calendar className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-3 text-slate-400" />
            <input
              type="date"
              aria-label="Pick historical date"
              value={datePreset === 'custom' ? customDate : startDateKey}
              onChange={(e) => {
                if (e.target.value) {
                  setCustomDate(e.target.value);
                  setDatePreset('custom');
                }
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-7 pr-2 py-1 text-[11px] font-medium"
            />
          </div>

          <select
            value={workspaceFilter}
            onChange={(e) => setWorkspaceFilter(e.target.value as any)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
          >
            <option value="all">All Workspaces</option>
            <option value="partner_crm">Partner CRM</option>
            <option value="leads_acquisition">Leads &amp; Growth</option>
          </select>

          <select
            value={selectedExecKey}
            onChange={(e) => {
              setSelectedExecKey(e.target.value);
              setSelectedHour(null);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
          >
            <option value="all">All Executives ({scoreboardRows.length})</option>
            {scoreboardRows.map((r) => (
              <option key={r.key} value={r.key}>
                {formatOwnerShortName(r.userName)} ({r.callsLogged})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleGenerateBrief()}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs cursor-pointer"
          >
            <Sparkles className="size-3.5" />
            AI Daily Brief
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsDraft(settings);
              setSettingsOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
          >
            <Settings2 className="size-3.5" />
            Benchmarks
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
            >
              <Download className="size-3.5" />
              CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadHybridEvents()}
            title={`Refresh (last updated ${formatIstTime(lastUpdatedAt.toISOString())})`}
            className="inline-flex size-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Calm 5-Card Executive KPI Strip (Neutral Hairlines + 2px Top Accents) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
        <button
          type="button"
          onClick={() => {
            setAlertsOnly(false);
            setSelectedExecKey('all');
          }}
          className="relative overflow-hidden text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-blue-500" />
          <div className="flex items-center justify-between gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Team Calls vs Target
            </p>
            {weeklyTrend && weeklyTrend.deltaPct !== null && (
              <span
                title={`7d vs prior 7d: ${weeklyTrend.curCalls} vs ${weeklyTrend.prevCalls} calls`}
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                  weeklyTrend.deltaPct >= 0
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                {weeklyTrend.deltaPct >= 0 ? (
                  <TrendingUp className="size-2.5" />
                ) : (
                  <TrendingDown className="size-2.5" />
                )}
                {weeklyTrend.deltaPct >= 0 ? `+${weeklyTrend.deltaPct}%` : `${weeklyTrend.deltaPct}%`} WoW
              </span>
            )}
          </div>
          <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white leading-tight">
            {teamKpis.totalCalls}{' '}
            <span className="text-xs font-medium text-slate-400">/ {teamKpis.totalTarget}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {teamKpis.targetPct}% · {teamKpis.totalConn} conn / {teamKpis.totalUnans} unans
          </p>
        </button>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Avg Connect Rate
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-400 leading-tight">
            {teamKpis.connectPct}%
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Window: {settings.workStartIst}–{settings.workEndIst} IST
          </p>
        </div>

        <button
          type="button"
          onClick={() => setTimelineFilter('orders')}
          className="relative overflow-hidden text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600 dark:bg-indigo-400" />
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Commercial Output
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white leading-tight">
            {formatINR(teamKpis.totalVal)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {teamKpis.totalQuotes} quotes / orders · {timelineSignalCounts.payment} pay promises
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTimelineFilter('tasks')}
          className="relative overflow-hidden text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-sky-600 dark:bg-sky-400" />
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Scheduled Cleared
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white leading-tight">
            {teamKpis.schedCleared}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Callbacks &amp; tasks completed
          </p>
        </button>

        <button
          type="button"
          onClick={() => setAlertsOnly((v) => !v)}
          className={`relative overflow-hidden text-left rounded-xl border p-3.5 shadow-xs transition-all cursor-pointer ${
            alertsOnly
              ? 'border-amber-400 dark:border-amber-600 bg-amber-50/50 dark:bg-amber-950/25 ring-1 ring-amber-400/40'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] hover:border-amber-300'
          }`}
        >
          <div className={`absolute inset-x-0 top-0 h-[2px] ${teamKpis.alertReps > 0 ? 'bg-amber-500' : 'bg-emerald-500'}`} />
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Integrity &amp; Idle Alerts
          </p>
          <p className={`mt-1 text-xl font-bold leading-tight ${teamKpis.alertReps > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {teamKpis.alertReps}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {teamKpis.alertReps === 0
              ? 'All executives clean'
              : alertsOnly
                ? 'Showing flagged only · click reset'
                : `>${settings.idleGapMinutes}m gap / late / burst`}
          </p>
        </button>
      </div>

      {/* ZONE A: Executive Scoreboard Matrix */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
          <div className="flex items-center gap-2">
            <UserCheck className="size-4 text-[#1E3A5F] dark:text-blue-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Zone A · Executive Scoreboard Matrix ({scoreboardRows.length})
            </h2>
          </div>
          <div className="flex items-center gap-1.5 text-[10.5px]">
            <ArrowUpDown className="size-3 text-slate-400" />
            {(
              [
                { id: 'score', label: 'Score' },
                { id: 'calls', label: 'Calls' },
                { id: 'connect', label: 'Connect %' },
                { id: 'value', label: 'Value ₹' },
                { id: 'idle', label: 'Idle Gap' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortKey(s.id)}
                className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                  sortKey === s.id
                    ? 'bg-[#1E3A5F] text-white dark:bg-blue-600'
                    : 'text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-auto max-h-[340px] custom-scrollbar">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700 text-[10.5px] font-semibold uppercase tracking-wider">
              <tr>
                <th className="py-2.5 px-3.5 min-w-[180px]">Executive &amp; Status</th>
                <th className="py-2.5 px-2.5 min-w-[76px] text-center" title="40% Calls/Connect · 25% Commercial Output · 20% Follow-Ups · 15% Punctuality/Remarks">
                  Score
                </th>
                <th className="py-2.5 px-3 min-w-[165px]">Work Window &amp; Idle</th>
                <th className="py-2.5 px-3 min-w-[190px]">Call Effort (Target {settings.dailyCallTarget})</th>
                <th className="py-2.5 px-3 min-w-[175px]">Commercial Output</th>
                <th className="py-2.5 px-3 min-w-[130px]">Pipeline Hygiene</th>
                <th className="py-2.5 px-3 min-w-[155px]">Integrity Flag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayedScoreboardRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    {loading
                      ? 'Loading live activity records...'
                      : alertsOnly
                        ? 'No executives flagged with integrity/idle alerts.'
                        : `No sales activity recorded for ${displayDateLabel}.`}
                  </td>
                </tr>
              ) : (
                displayedScoreboardRows.map((row) => {
                  const shortExec = formatOwnerShortName(row.userName);
                  const wsLabels = Array.from(
                    new Set(row.workspaces.map((w) => (w === 'leads_acquisition' ? 'Growth' : 'Partner'))),
                  ).join(' · ');
                  const pct = Math.min(100, Math.round((row.callsLogged / Math.max(1, row.targetCalls)) * 100));
                  const focused = selectedExecKey === row.key;
                  const scoreTone =
                    row.dayStatus === 'leave' || row.dayStatus === 'field_visit'
                      ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                      : row.disciplineScore >= 80
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : row.disciplineScore >= 55
                          ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                          : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
                  return (
                    <tr
                      key={row.key}
                      onClick={() => {
                        setSelectedExecKey((prev) => (prev === row.key ? 'all' : row.key));
                        setSelectedHour(null);
                      }}
                      className={`cursor-pointer transition-colors ${
                        focused
                          ? 'bg-blue-50/75 dark:bg-blue-950/35'
                          : 'even:bg-slate-50/40 dark:even:bg-slate-800/20 hover:bg-blue-50/35 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="relative flex size-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                              {getPartnerMonogram(shortExec)}
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 size-2 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                                  row.dayStatus === 'leave'
                                    ? 'bg-sky-400'
                                    : row.liveStatus === 'Active'
                                      ? 'bg-emerald-500'
                                      : row.liveStatus === 'Idle'
                                        ? 'bg-amber-500'
                                        : 'bg-slate-400'
                                }`}
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 dark:text-white truncate" title={row.userName}>
                                {shortExec}
                              </p>
                              <p className="text-[10.5px] text-slate-500 truncate">
                                {row.dayStatus === 'leave'
                                  ? `On Leave${row.overrideNote ? ` · ${row.overrideNote}` : ''}`
                                  : row.dayStatus === 'field_visit'
                                    ? `Field Visit${row.overrideNote ? ` · ${row.overrideNote}` : ''}`
                                    : row.liveStatus === 'Active' && row.minutesSinceLastAction !== null
                                      ? `Active ${row.minutesSinceLastAction}m ago`
                                      : row.liveStatus === 'Idle' && row.minutesSinceLastAction !== null
                                        ? `Idle ${row.minutesSinceLastAction}m`
                                        : wsLabels}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            title="Set Status / Custom Target"
                            onClick={(e) => {
                              e.stopPropagation();
                              openOverrideModal(row);
                            }}
                            className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                          >
                            <SlidersHorizontal className="size-3.5" />
                          </button>
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-center tabular-nums">
                        <span
                          title={row.scoreBreakdown}
                          className={`inline-flex items-center justify-center rounded-lg border px-2 py-0.5 text-xs font-bold ${scoreTone}`}
                        >
                          {row.dayStatus === 'leave' ? 'L' : row.dayStatus === 'field_visit' ? 'FV' : row.disciplineScore}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 tabular-nums">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className={`font-semibold ${row.isLateStart ? 'text-amber-700 dark:text-amber-300' : 'text-slate-800 dark:text-slate-200'}`}>
                            {row.firstActionIso ? formatIstTime(row.firstActionIso) : '—'}
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="text-slate-700 dark:text-slate-300">
                            {row.lastActionIso ? formatIstTime(row.lastActionIso) : '—'}
                          </span>
                        </div>
                        <p className={`text-[10.5px] mt-0.5 ${row.longestIdleGapMins > settings.idleGapMinutes && row.dayStatus === 'active' ? 'text-amber-700 dark:text-amber-300 font-bold' : 'text-slate-500'}`}>
                          Max idle: {row.longestIdleGapMins}m
                        </p>
                      </td>

                      <td className="py-2.5 px-3 tabular-nums">
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          <span className="text-slate-900 dark:text-white">
                            {row.callsLogged} / {row.targetCalls}{' '}
                            <span className="font-normal text-slate-500">· Unique: {row.uniqueAccountsTouched}</span>
                          </span>
                          <span className="text-emerald-700 dark:text-emerald-400">
                            {row.connectPct}% conn
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${pct >= 80 ? 'bg-emerald-600' : pct >= 45 ? 'bg-blue-600' : 'bg-amber-500'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {row.connectedCalls} connected · {row.unansweredCalls} unanswered
                          {row.repeatDialCount > 0 ? (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold"> · {row.repeatDialCount} repeat burst</span>
                          ) : null}
                        </p>
                      </td>

                      <td className="py-2.5 px-3 tabular-nums">
                        <p className="text-[11px] text-slate-700 dark:text-slate-200">
                          WA: <strong>{row.whatsappCount}</strong> · Quotes: <strong>{row.proformaCount}</strong> · Ord: <strong>{row.orderCount}</strong>
                        </p>
                        <p className="text-[10.5px] font-mono font-semibold text-indigo-700 dark:text-indigo-300 mt-0.5">
                          {row.paymentPromisedInr > 0
                            ? `Promised: ${formatINR(row.paymentPromisedInr)}`
                            : row.commercialValueInr > 0
                              ? formatINR(row.commercialValueInr)
                              : '₹0 logged'}
                        </p>
                      </td>

                      <td className="py-2.5 px-3 text-[11px] text-slate-700 dark:text-slate-300 tabular-nums">
                        <p>Sched: <strong>{row.scheduledCleared}</strong> · Tasks: <strong>{row.tasksCompleted}</strong></p>
                        <p className="text-[10.5px] text-slate-500">New touched: {row.newUncalledTouched}</p>
                      </td>

                      <td className="py-2.5 px-3">{renderIntegrityPills(row.integrityFlags)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ZONE B: Hourly Work-Rhythm Heatmap (9 AM – 6 PM IST) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-[#0F6B54] dark:text-emerald-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Zone B · Hourly Work-Rhythm Heatmap (IST)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[10.5px] font-semibold">
              <button
                type="button"
                onClick={() => setHeatmapMode('calls')}
                className={`rounded-md px-2 py-0.5 cursor-pointer ${
                  heatmapMode === 'calls'
                    ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                Calls Only
              </button>
              <button
                type="button"
                onClick={() => setHeatmapMode('all')}
                className={`rounded-md px-2 py-0.5 cursor-pointer ${
                  heatmapMode === 'all'
                    ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                All Actions
              </button>
            </div>
            {(selectedExecKey !== 'all' || selectedHour !== null) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedExecKey('all');
                  setSelectedHour(null);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-blue-100 dark:bg-blue-950/60 px-2.5 py-0.5 text-[10.5px] font-bold text-blue-800 dark:text-blue-200 cursor-pointer"
              >
                Showing: {formatOwnerShortName(focusedExecName || 'All')}
                {selectedHour !== null ? ` @ ${selectedHour > 12 ? `${selectedHour - 12} PM` : `${selectedHour} ${selectedHour === 12 ? 'PM' : 'AM'}`}` : ''} · Reset
                <X className="size-3" />
              </button>
            )}
          </div>
        </div>

        <div className="p-4 overflow-x-auto custom-scrollbar">
          {heatmapRows.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">No hourly rhythm data yet.</p>
          ) : (
            <table className="w-full min-w-[680px] border-separate border-spacing-1 text-[11px]">
              <thead>
                <tr>
                  <th className="text-left font-semibold text-slate-500 pb-1 w-36">Executive</th>
                  {HEATMAP_HOURS.map((hr) => {
                    const label = hr === 12 ? '12 PM' : hr > 12 ? `${hr - 12} PM` : `${hr} AM`;
                    const isLunch = hr === 13;
                    return (
                      <th key={hr} className={`text-center font-semibold pb-1 ${isLunch ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500'}`}>
                        {label}
                        {isLunch && <span className="block text-[9px] font-normal">Lunch</span>}
                      </th>
                    );
                  })}
                  <th className="text-right font-semibold text-slate-500 pb-1 w-14">Total</th>
                </tr>
              </thead>
              <tbody>
                {heatmapRows.map((row) => (
                  <tr key={row.key}>
                    <td className="font-semibold text-slate-800 dark:text-slate-200 pr-2 truncate max-w-[140px]" title={row.userName}>
                      {formatOwnerShortName(row.userName)}
                    </td>
                    {HEATMAP_HOURS.map((hr) => {
                      const count = row.countsByHour[hr] || 0;
                      const isActive = selectedExecKey === row.key && selectedHour === hr;
                      return (
                        <td key={hr}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedExecKey(row.key);
                              setSelectedHour((prev) => (selectedExecKey === row.key && prev === hr ? null : hr));
                            }}
                            className={`w-full h-8 rounded-md border font-mono text-[11px] font-bold transition-all cursor-pointer tabular-nums ${heatCellClass(count, hr === 13)} ${isActive ? 'ring-2 ring-blue-600 ring-offset-1' : 'hover:opacity-90'}`}
                            title={`${formatOwnerShortName(row.userName)} · ${hr}:00 IST · ${count} ${heatmapMode === 'calls' ? 'call(s)' : 'action(s)'}`}
                          >
                            {count > 0 ? count : '·'}
                          </button>
                        </td>
                      );
                    })}
                    <td className="text-right font-mono font-bold text-slate-900 dark:text-white pl-2 tabular-nums">
                      {row.total}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="pt-2 pr-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                    Team Total
                  </td>
                  {HEATMAP_HOURS.map((hr) => (
                    <td
                      key={hr}
                      className="pt-2 text-center font-mono text-[10.5px] font-bold text-slate-600 dark:text-slate-300 tabular-nums"
                    >
                      {heatmapColTotals.totals[hr] > 0 ? heatmapColTotals.totals[hr] : '—'}
                    </td>
                  ))}
                  <td className="pt-2 text-right font-mono text-[11px] font-extrabold text-slate-900 dark:text-white pl-2 tabular-nums">
                    {heatmapColTotals.grand}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </section>

      {/* ZONE C: Minute-by-Minute Audit Timeline & 1-Click Coaching */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 mr-2">
                Zone C · Audit Timeline
              </h2>
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'calls', label: 'Calls' },
                  { id: 'whatsapp', label: 'WhatsApp' },
                  { id: 'quotes', label: 'Quotes' },
                  { id: 'orders', label: 'Orders & Pay' },
                  { id: 'tasks', label: 'Tasks' },
                  { id: 'stages', label: 'Stage Moves' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTimelineFilter(pill.id)}
                  className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                    timelineFilter === pill.id
                      ? 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-blue-600 dark:bg-blue-600'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-3 text-slate-400" />
                <input
                  type="text"
                  value={timelineSearch}
                  onChange={(e) => setTimelineSearch(e.target.value)}
                  placeholder="Search remarks, firm..."
                  className="h-7 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-7 pr-6 text-[11px]"
                />
                {timelineSearch && (
                  <button
                    type="button"
                    onClick={() => setTimelineSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTimelineOrder((o) => (o === 'newest' ? 'oldest' : 'newest'))}
                className="text-[10.5px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                {timelineOrder === 'newest' ? 'Newest ↓' : 'Oldest ↑'}
              </button>
            </div>
          </div>

          {(timelineSignalCounts.payment > 0 || timelineSignalCounts.quality > 0 || timelineSignalCounts.order > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                Smart Signals:
              </span>
              {timelineSignalCounts.payment > 0 && (
                <button
                  type="button"
                  onClick={() => setSignalFilter((v) => (v === 'payment' ? 'all' : 'payment'))}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold cursor-pointer tabular-nums ${
                    signalFilter === 'payment'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-300'
                  }`}
                >
                  <Wallet className="size-3" /> Payment Promises ({timelineSignalCounts.payment})
                </button>
              )}
              {timelineSignalCounts.quality > 0 && (
                <button
                  type="button"
                  onClick={() => setSignalFilter((v) => (v === 'quality' ? 'all' : 'quality'))}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold cursor-pointer tabular-nums ${
                    signalFilter === 'quality'
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-300'
                  }`}
                >
                  <ShieldAlert className="size-3" /> Quality Alerts ({timelineSignalCounts.quality})
                </button>
              )}
              {timelineSignalCounts.order > 0 && (
                <button
                  type="button"
                  onClick={() => setSignalFilter((v) => (v === 'order' ? 'all' : 'order'))}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold cursor-pointer tabular-nums ${
                    signalFilter === 'order'
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/35 dark:text-indigo-300'
                  }`}
                >
                  <Sparkles className="size-3" /> Order / Quote ({timelineSignalCounts.order})
                </button>
              )}
              {signalFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSignalFilter('all')}
                  className="text-blue-600 dark:text-blue-400 hover:underline px-1 cursor-pointer font-semibold"
                >
                  Clear
                </button>
              )}
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto custom-scrollbar">
          {timelineEntries.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No timeline events match the current filter.
            </div>
          ) : (
            timelineEntries.map((item) => {
              if (item.kind === 'gap') {
                return (
                  <div
                    key={item.id}
                    className={`px-4 py-1.5 flex items-center gap-2 text-[11px] font-semibold ${
                      item.gapType === 'lunch'
                        ? 'bg-slate-100/80 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300'
                        : 'bg-amber-50/90 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {item.gapType === 'lunch' ? (
                      <Utensils className="size-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="size-3.5 shrink-0" />
                    )}
                    <span>
                      {item.gapType === 'lunch' ? 'Lunch Break' : '⚠ Idle Gap'}: {item.minutes}m ({formatIstTime(item.fromIso)} → {formatIstTime(item.toIso)})
                    </span>
                  </div>
                );
              }

              const ev = item.event;
              const badge = ACTION_BADGE_MAP[ev.actionType] || ACTION_BADGE_MAP.remark_added;
              const signal = detectTimelineSignal(ev);
              const cleanEntity = formatPartnerDisplayName(ev.entityName || 'Account');
              const cleanLoc = cleanDistrictState(ev.districtState);
              const dwell = Number(ev.metadata?.dwell_seconds);
              const amt = Number(ev.metadata?.amount_inr);
              const isFastLog = Number.isFinite(dwell) && dwell > 0 && dwell < 10;
              const inspectUrl =
                ev.entityType === 'customer' && ev.entityId
                  ? `/call-mode?customerId=${ev.entityId}`
                  : ev.entityType === 'lead' && ev.entityId
                    ? `/leads/call-mode?leadId=${ev.entityId}`
                    : null;
              const rowBorder =
                signal === 'payment'
                  ? 'border-l-[3px] border-l-emerald-500'
                  : signal === 'quality'
                    ? 'border-l-[3px] border-l-rose-500'
                    : signal === 'order'
                      ? 'border-l-[3px] border-l-indigo-500'
                      : 'border-l-[3px] border-l-transparent';

              return (
                <div key={item.id} className={`${rowBorder} px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 space-y-1.5`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatIstTime(ev.createdAt)}
                      </span>
                      {item.elapsedMinutesFromPrev !== null && item.elapsedMinutesFromPrev > 0 && (
                        <span className="text-[10px] font-mono text-slate-400">
                          +{item.elapsedMinutesFromPrev}m
                        </span>
                      )}
                      <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {cleanEntity}
                      </span>
                      {cleanLoc && cleanLoc !== 'Location unset' && (
                        <span className="text-[11px] text-slate-500">· {cleanLoc}</span>
                      )}
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">
                        {ev.workspace === 'leads_acquisition' ? 'Growth' : 'Partner'} · {formatOwnerShortName(ev.userName)}
                      </span>
                      {signal === 'payment' && (
                        <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <Wallet className="size-2.5" /> Payment Promise
                        </span>
                      )}
                      {signal === 'quality' && (
                        <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300">
                          <ShieldAlert className="size-2.5" /> Quality Alert
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {latestCoachingByEventId.has(ev.id) ? (
                        <span
                          title={`Coached by ${latestCoachingByEventId.get(ev.id)!.coachedByName}: ${latestCoachingByEventId.get(ev.id)!.note}`}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300"
                        >
                          <CheckCircle2 className="size-3" />
                          Coached
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCoachEventId((prev) => (prev === ev.id ? null : ev.id));
                            setNudgeEventId(null);
                            setCoachText('');
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer"
                        >
                          <CheckCircle2 className="size-3" />
                          Mark Coached
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setNudgeEventId((prev) => (prev === ev.id ? null : ev.id));
                          setCoachEventId(null);
                          setNudgeText('');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 hover:text-indigo-700 cursor-pointer"
                      >
                        <MessageSquare className="size-3" />
                        Nudge
                      </button>
                      {inspectUrl && (
                        <button
                          type="button"
                          onClick={() => navigate(inspectUrl)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                        >
                          <ExternalLink className="size-3" />
                          Inspect
                        </button>
                      )}
                    </div>
                  </div>

                  {ev.summaryText && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 pl-0 sm:pl-14 leading-relaxed">
                      {ev.summaryText}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pl-0 sm:pl-14 text-[10px]">
                    {ev.outcome && (
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-semibold text-slate-700 dark:text-slate-300">
                        Outcome: {ev.outcome}
                      </span>
                    )}
                    {ev.metadata?.used_ai_polish && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-0.5 font-semibold text-indigo-700 dark:text-indigo-300">
                        <Sparkles className="size-2.5" /> AI Polished
                      </span>
                    )}
                    {Number.isFinite(dwell) && dwell > 0 && (
                      <span
                        title="Time spent on account screen before saving log (not phone talk time)"
                        className={`rounded px-1.5 py-0.5 font-mono font-semibold ${
                          isFastLog
                            ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {isFastLog ? '⚡ ' : 'Screen '}
                        {formatDurationShort(dwell)}
                        {isFastLog ? ' fast-log' : ''}
                      </span>
                    )}
                    {Number.isFinite(amt) && amt > 0 && (
                      <span className="rounded bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {formatINR(amt)}
                      </span>
                    )}
                    {ev.metadata?.from_stage && ev.metadata?.to_stage && ev.metadata.from_stage !== ev.metadata.to_stage && (
                      <span className="rounded bg-violet-50 dark:bg-violet-950/50 px-1.5 py-0.5 font-semibold text-violet-700 dark:text-violet-300">
                        {ev.metadata.from_stage} → {ev.metadata.to_stage}
                      </span>
                    )}
                  </div>

                  {coachEventId === ev.id && (
                    <div className="sm:pl-14 pt-1 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={coachText}
                        onChange={(e) => setCoachText(e.target.value)}
                        placeholder={`Log coaching takeaway for ${ev.userName}...`}
                        className="flex-1 min-w-[220px] rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingCoach || !coachText.trim()}
                        onClick={() => void handleMarkCoached(ev)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] disabled:opacity-50 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        <CheckCircle2 className="size-3" /> Save Coached
                      </button>
                    </div>
                  )}

                  {nudgeEventId === ev.id && (
                    <div className="sm:pl-14 pt-1 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={nudgeText}
                        onChange={(e) => setNudgeText(e.target.value)}
                        placeholder={`Send quick coaching note to ${ev.userName}...`}
                        className="flex-1 min-w-[220px] rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={sendingNudge || !nudgeText.trim()}
                        onClick={() => void handleSendNudge(ev)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        <Send className="size-3" /> Push Alert
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Per-Executive Status & Custom Target Modal */}
      {overrideTargetRow && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 p-4"
          onClick={() => setOverrideTargetRow(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">{overrideTargetRow.userName}</h3>
                <p className="text-[11px] text-muted-foreground">
                  {activeOverrideDateKey ? `Status for ${activeOverrideDateKey}` : 'Standing Default Call Target'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverrideTargetRow(null)}
                className="rounded p-1 hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleSaveOverride} className="space-y-3 text-xs">
              {activeOverrideDateKey && (
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1.5">Day Status</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'active', label: 'Active' },
                        { id: 'leave', label: 'On Leave' },
                        { id: 'field_visit', label: 'Field Visit' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setOverrideDraftStatus(opt.id)}
                        className={`rounded-lg border px-2 py-1.5 font-semibold cursor-pointer ${
                          overrideDraftStatus === opt.id
                            ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white dark:border-blue-600 dark:bg-blue-600'
                            : 'border-border bg-background text-foreground hover:bg-muted'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-[10.5px] text-muted-foreground">
                    Leave &amp; Field Visit excuse Late Start and Idle &gt;{settings.idleGapMinutes}m alerts cleanly.
                  </p>
                </div>
              )}
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">
                  Custom Daily Call Target (optional)
                </label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  placeholder={`Default (${settings.dailyCallTarget})`}
                  value={overrideDraftTarget}
                  onChange={(e) => setOverrideDraftTarget(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Note (optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Territory visit in Jaipur / Half-day leave"
                  value={overrideDraftNote}
                  onChange={(e) => setOverrideDraftNote(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setOverrideTargetRow(null)}
                  className="rounded-lg border border-border px-3 py-1.5 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingOverride}
                  className="rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] px-4 py-1.5 font-bold text-white cursor-pointer"
                >
                  {savingOverride ? 'Saving...' : 'Save Override'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Benchmarks Settings Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 p-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold text-foreground">Activity Benchmarks (IST)</h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded p-1 hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSettings} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Work Start (IST)</label>
                  <input
                    type="time"
                    value={settingsDraft.workStartIst}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, workStartIst: e.target.value })}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Work End (IST)</label>
                  <input
                    type="time"
                    value={settingsDraft.workEndIst}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, workEndIst: e.target.value })}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Daily Call Target</label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={settingsDraft.dailyCallTarget}
                    onChange={(e) => {
                      const v = Math.max(5, Number(e.target.value) || 50);
                      setSettingsDraft({
                        ...settingsDraft,
                        dailyCallTarget: v,
                        partnerCallTarget: v,
                        growthCallTarget: v,
                      });
                    }}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Idle Alert Threshold (min)</label>
                  <input
                    type="number"
                    min={10}
                    max={180}
                    value={settingsDraft.idleGapMinutes}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, idleGapMinutes: Number(e.target.value) || 30 })}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Lunch Start (IST)</label>
                  <input
                    type="time"
                    value={settingsDraft.lunchStartIst}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, lunchStartIst: e.target.value })}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Lunch Grace (min)</label>
                  <input
                    type="number"
                    min={15}
                    max={90}
                    value={settingsDraft.lunchGraceMinutes}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, lunchGraceMinutes: Number(e.target.value) || 45 })}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="rounded-lg border border-border px-3 py-1.5 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] px-4 py-1.5 font-bold text-white cursor-pointer"
                >
                  {savingSettings ? 'Saving...' : 'Save Benchmarks'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ZONE D: AI Daily Audit Brief Modal */}
      {briefOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 p-4"
          onClick={() => setBriefOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl border border-border bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-gradient-to-r from-[#0B2829] via-[#0F3A3C] to-[#134B4E] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-amber-300" />
                <div>
                  <h3 className="text-sm font-bold">AI Daily Audit Brief · {displayDateLabel}</h3>
                  <p className="text-[10.5px] text-teal-100">
                    {briefSource === 'ai' ? 'Generated via Gemini 2.5 Flash' : 'Verified Deterministic Summary'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {briefMarkdown && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(briefMarkdown).catch(() => {});
                      addToast('Daily Audit Brief copied for WhatsApp!', 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-white/15 hover:bg-white/25 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                  >
                    <Copy className="size-3" /> Copy for WhatsApp
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBriefOpen(false)}
                  className="rounded-md p-1 bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5 text-xs leading-relaxed text-slate-800 dark:text-slate-100 custom-scrollbar">
              {briefLoading ? (
                <div className="py-12 text-center text-slate-500 animate-pulse">
                  Analyzing executive call rhythm, connect rates &amp; commercial output...
                </div>
              ) : (
                <MarkdownRenderer content={briefMarkdown} />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ActivityCommandCenterPage;
