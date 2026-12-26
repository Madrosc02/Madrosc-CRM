import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlarmClock,
  AlertTriangle,
  BellRing,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Layers,
  List,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useNotifications } from '../components/notifications/GlobalNotificationCenter';
import { emitScheduleUpdated } from '../components/common/FollowUpDateTimePicker';
import { formatINR, formatLakhs } from '../lib/currencyFormat';
import {
  formatOwnerShortName,
  formatPartnerDisplayName,
  getMonogramClasses,
  getPartnerMonogram,
} from '../lib/partnerDisplay';
import {
  completeSmartTask,
  deleteSmartTask,
  reopenSmartTask,
  sendTaskNudgeNotification,
  updateSmartTask,
} from '../services/smartTasksApi';
import { buildWhatsAppUrl } from '../utils';
import type { Customer } from '../types';
import type { SmartTask, SmartTaskPriority } from '../types/notifications';

type PrimaryTab = 'my_tasks' | 'allocated' | 'team';
type StatusChip = 'pending' | 'overdue' | 'today' | 'upcoming' | 'completed';
type ViewMode = 'timeline' | 'partner' | 'list';
type IntentTag = 'quality' | 'collection' | 'retry' | 'order' | null;

const PRIORITY_STYLES: Record<SmartTaskPriority, string> = {
  Urgent: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  High: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  Medium: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-300',
  Low: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const INTENT_META: Record<Exclude<IntentTag, null>, { label: string; badgeCls: string; borderCls: string }> = {
  quality: {
    label: 'Quality / Batch',
    badgeCls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    borderCls: 'border-l-rose-500',
  },
  collection: {
    label: 'Collection',
    badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    borderCls: 'border-l-emerald-500',
  },
  order: {
    label: 'Order / Sales',
    badgeCls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
    borderCls: 'border-l-indigo-500',
  },
  retry: {
    label: 'Retry Call',
    badgeCls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    borderCls: 'border-l-slate-400',
  },
};

/**
 * Strips raw legacy bracket tags such as:
 * "[Repeat Order Call|Medium|Unassigned] The batch he receives is wrong..."
 * into clean display title + structured metadata.
 */
function parseTaskPresentation(task: SmartTask): {
  headline: string;
  body: string | null;
  displayCategory: string;
  parsedPriority: SmartTaskPriority | null;
  intent: IntentTag;
} {
  const rawTitle = (task.title || task.task || '').trim();
  const bracketRe = /^\[([^\]|]+)(?:\|([^\]|]+))?(?:\|([^\]]+))?\]\s*/;
  const match = bracketRe.exec(rawTitle);

  let headline = rawTitle;
  let parsedCategory: string | null = null;
  let parsedPriority: SmartTaskPriority | null = null;

  if (match) {
    parsedCategory = match[1]?.trim() || null;
    const rawPri = match[2]?.trim();
    if (rawPri === 'Urgent' || rawPri === 'High' || rawPri === 'Medium' || rawPri === 'Low') {
      parsedPriority = rawPri;
    }
    headline = rawTitle.slice(match[0].length).trim() || parsedCategory || 'Follow-up task';
  }

  let body: string | null = null;
  if (task.title && task.task && task.task.trim() !== task.title.trim()) {
    const cleanedBody = task.task.replace(bracketRe, '').trim();
    if (cleanedBody && cleanedBody !== headline) body = cleanedBody;
  }

  const hay = `${parsedCategory || ''} ${headline} ${body || ''} ${task.category}`.toLowerCase();
  let intent: IntentTag = null;
  if (/(wrong batch|batch|damaged|leak|short expiry|near expiry|expired|defect|complaint|return|breakage)/.test(hay)) {
    intent = 'quality';
  } else if (/(payment|neft|utr|rtgs|cheque|upi|dues|balance|outstanding|collect|recovery)/.test(hay)) {
    intent = 'collection';
  } else if (/(unanswered|no answer|re-attempt|reattempt|retry|busy|switched off|not reachable)/.test(hay)) {
    intent = 'retry';
  } else if (/(repeat order|proforma|dispatch|stock|rate|order|scheme|sample)/.test(hay)) {
    intent = 'order';
  }

  return {
    headline,
    body,
    displayCategory: parsedCategory || task.category || 'Follow-Up',
    parsedPriority,
    intent,
  };
}

function getIstDateKey(offsetDays = 0): string {
  const ref = new Date(Date.now() + offsetDays * 86_400_000);
  return ref.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function buildIstSnoozeIso(option: '2h' | 'today5' | 'tmrw11' | 'plus2d'): string {
  if (option === '2h') {
    return new Date(Date.now() + 2 * 3_600_000).toISOString();
  }
  if (option === 'today5') {
    const candidate = new Date(`${getIstDateKey(0)}T17:00:00+05:30`);
    if (candidate.getTime() <= Date.now() + 15 * 60_000) {
      return new Date(`${getIstDateKey(1)}T11:00:00+05:30`).toISOString();
    }
    return candidate.toISOString();
  }
  if (option === 'tmrw11') {
    return new Date(`${getIstDateKey(1)}T11:00:00+05:30`).toISOString();
  }
  return new Date(`${getIstDateKey(2)}T11:00:00+05:30`).toISOString();
}

function formatDueCountdown(iso: string, completed: boolean): { label: string; tone: 'red' | 'amber' | 'slate' | 'emerald' } {
  if (completed) return { label: 'Completed', tone: 'emerald' };
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return { label: '—', tone: 'slate' };
  const diffMins = Math.round((ts - Date.now()) / 60_000);
  if (diffMins < 0) {
    const abs = Math.abs(diffMins);
    const label =
      abs >= 1440
        ? `Overdue ${Math.floor(abs / 1440)}d`
        : abs >= 60
          ? `Overdue ${Math.floor(abs / 60)}h`
          : `Overdue ${abs}m`;
    return { label, tone: 'red' };
  }
  if (diffMins <= 60) {
    return { label: diffMins <= 1 ? 'Due now' : `In ${diffMins}m`, tone: 'amber' };
  }
  if (diffMins < 1440) {
    return { label: `In ${Math.floor(diffMins / 60)}h`, tone: 'amber' };
  }
  return {
    label: new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
    tone: 'slate',
  };
}

function isSameIstDay(iso: string | null | undefined, refDate = new Date()): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) ===
    refDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  );
}

function getTimeBucket(t: SmartTask, nowMs: number, endTodayMs: number): 'overdue' | 'today' | 'upcoming' | 'completed' {
  if (t.completed) return 'completed';
  const ms = new Date(t.dueDate).getTime();
  if (Number.isNaN(ms)) return 'upcoming';
  if (ms < nowMs) return 'overdue';
  if (ms <= endTodayMs) return 'today';
  return 'upcoming';
}

export const TasksCommandCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { customers, openDetailModal } = useApp();
  const { user, userDisplayName, enterpriseRole } = useAuth();
  const { addToast } = useToast();
  const { smartTasks, teamMembers, refreshSmartTasks, openSmartTaskModal } = useNotifications();

  const currentUserId = user?.id || null;
  const currentUserName = userDisplayName || user?.email?.split('@')[0] || 'User';
  const isManager =
    enterpriseRole === 'super_admin' ||
    enterpriseRole === 'sales_manager' ||
    (user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com';
  const isSuperAdmin =
    enterpriseRole === 'super_admin' ||
    (user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com';

  const initialTab = (searchParams.get('tab') as PrimaryTab | null) || 'my_tasks';
  const [activeTab, setActiveTab] = useState<PrimaryTab>(
    initialTab === 'team' && !isManager ? 'my_tasks' : initialTab,
  );
  const [myChip, setMyChip] = useState<StatusChip>('pending');
  const [intentFilter, setIntentFilter] = useState<IntentTag>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('timeline');
  const [allocatedView, setAllocatedView] = useState<'pending' | 'completed'>('pending');
  const [priorityFilter, setPriorityFilter] = useState<'All' | SmartTaskPriority>('All');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [closingNote, setClosingNote] = useState('');
  const [snoozeOpenId, setSnoozeOpenId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const snoozeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!snoozeOpenId) return;
    const onOutside = (e: MouseEvent) => {
      if (snoozeRef.current && !snoozeRef.current.contains(e.target as Node)) {
        setSnoozeOpenId(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSnoozeOpenId(null);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [snoozeOpenId]);

  const customerById = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

  const isMyTask = (t: SmartTask) =>
    currentUserId && t.assignedToUserId
      ? t.assignedToUserId === currentUserId
      : !t.assignedToUserId;

  const isAllocatedByMe = (t: SmartTask) =>
    Boolean(
      currentUserId &&
        t.createdByUserId === currentUserId &&
        t.assignedToUserId &&
        t.assignedToUserId !== currentUserId,
    );

  // Count pending sibling tasks per entity so duplicate retries jump right out
  const pendingCountByEntity = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of smartTasks) {
      if (t.completed) continue;
      const key = t.customerId
        ? `c:${t.customerId}`
        : t.leadId
          ? `l:${t.leadId}`
          : t.entityName
            ? `n:${t.entityName.trim().toLowerCase()}`
            : null;
      if (key) map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [smartTasks]);

  const getEntityKey = (t: SmartTask): string | null =>
    t.customerId
      ? `c:${t.customerId}`
      : t.leadId
        ? `l:${t.leadId}`
        : t.entityName
          ? `n:${t.entityName.trim().toLowerCase()}`
          : null;

  const kpis = useMemo(() => {
    const nowMs = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endTodayMs = endOfToday.getTime();

    const myPendingTasks = smartTasks.filter((t) => isMyTask(t) && !t.completed);
    const dueToday = myPendingTasks.filter((t) => {
      const ms = new Date(t.dueDate).getTime();
      return ms >= nowMs && ms <= endTodayMs;
    }).length;
    const partnerTasks = myPendingTasks.filter((t) => Boolean(t.customerId) || t.workspace === 'partner_crm').length;
    const leadTasks = myPendingTasks.filter((t) => Boolean(t.leadId) || t.workspace === 'leads_acquisition').length;

    const overdueTasks = smartTasks.filter((t) => {
      if (t.completed) return false;
      if (!isManager && !isMyTask(t)) return false;
      return new Date(t.dueDate).getTime() < nowMs;
    });
    const overdueCustIds = new Set<string>();
    let overdueExposure = 0;
    for (const t of overdueTasks) {
      if (t.customerId && !overdueCustIds.has(t.customerId)) {
        overdueCustIds.add(t.customerId);
        const bal = Number(customerById.get(t.customerId)?.outstandingBalance) || 0;
        if (bal > 0) overdueExposure += bal;
      }
    }

    const allocatedPending = smartTasks.filter((t) => isAllocatedByMe(t) && !t.completed).length;
    const allocatedDone = smartTasks.filter((t) => isAllocatedByMe(t) && t.completed).length;
    const completedToday = smartTasks.filter((t) => {
      if (!t.completed) return false;
      if (!isManager && !isMyTask(t) && !isAllocatedByMe(t)) return false;
      return isSameIstDay(t.completedAt || t.dueDate);
    }).length;

    return {
      myPending: myPendingTasks.length,
      dueToday,
      partnerTasks,
      leadTasks,
      overdueCritical: overdueTasks.length,
      overdueExposure,
      allocatedPending,
      allocatedDone,
      completedToday,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartTasks, currentUserId, isManager, customerById]);

  const myTasksCount = kpis.myPending;

  const execScorecard = useMemo(() => {
    const nowMs = Date.now();
    const map = new Map<string, { name: string; pending: number; overdue: number; doneToday: number }>();
    for (const m of teamMembers) {
      map.set(m.userId, { name: formatOwnerShortName(m.displayName), pending: 0, overdue: 0, doneToday: 0 });
    }
    for (const t of smartTasks) {
      const key = t.assignedToUserId || 'unassigned';
      if (!map.has(key)) {
        map.set(key, { name: formatOwnerShortName(t.assignedToName || 'Unassigned'), pending: 0, overdue: 0, doneToday: 0 });
      }
      const entry = map.get(key)!;
      if (t.completed) {
        if (isSameIstDay(t.completedAt || t.dueDate)) entry.doneToday += 1;
      } else {
        entry.pending += 1;
        if (new Date(t.dueDate).getTime() < nowMs) entry.overdue += 1;
      }
    }
    return Array.from(map.entries()).map(([id, data]) => ({ id, ...data }));
  }, [teamMembers, smartTasks]);

  const baseTabTasks = useMemo(() => {
    const nowMs = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endTodayMs = endOfToday.getTime();
    const q = search.trim().toLowerCase();

    return smartTasks.filter((t) => {
      if (activeTab === 'my_tasks') {
        if (!isMyTask(t)) return false;
        if (myChip === 'completed') return t.completed;
        if (t.completed) return false;
        const dueMs = new Date(t.dueDate).getTime();
        if (myChip === 'overdue' && dueMs >= nowMs) return false;
        if (myChip === 'today' && (dueMs < nowMs || dueMs > endTodayMs)) return false;
        if (myChip === 'upcoming' && dueMs <= endTodayMs) return false;
      } else if (activeTab === 'allocated') {
        if (!isAllocatedByMe(t)) return false;
        if (allocatedView === 'pending' && t.completed) return false;
        if (allocatedView === 'completed' && !t.completed) return false;
        if (assigneeFilter !== 'ALL' && t.assignedToUserId !== assigneeFilter) return false;
      } else if (activeTab === 'team') {
        if (assigneeFilter !== 'ALL' && (t.assignedToUserId || 'unassigned') !== assigneeFilter) return false;
      }

      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.title || ''} ${t.task} ${t.entityName || ''} ${t.assignedToName || ''} ${t.createdByName || ''} ${t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartTasks, activeTab, myChip, allocatedView, assigneeFilter, priorityFilter, search, currentUserId]);

  const intentCounts = useMemo(() => {
    let quality = 0;
    let collection = 0;
    let retry = 0;
    let order = 0;
    for (const t of baseTabTasks) {
      const { intent } = parseTaskPresentation(t);
      if (intent === 'quality') quality += 1;
      else if (intent === 'collection') collection += 1;
      else if (intent === 'retry') retry += 1;
      else if (intent === 'order') order += 1;
    }
    return { quality, collection, retry, order };
  }, [baseTabTasks]);

  const visibleTasks = useMemo(() => {
    const filtered = intentFilter
      ? baseTabTasks.filter((t) => parseTaskPresentation(t).intent === intentFilter)
      : baseTabTasks;
    return [...filtered].sort((a, b) => {
      if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
      return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
    });
  }, [baseTabTasks, intentFilter]);

  const timelineGroups = useMemo(() => {
    const nowMs = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endTodayMs = endOfToday.getTime();
    const groups: Record<'overdue' | 'today' | 'upcoming' | 'completed', SmartTask[]> = {
      overdue: [],
      today: [],
      upcoming: [],
      completed: [],
    };
    for (const t of visibleTasks) {
      groups[getTimeBucket(t, nowMs, endTodayMs)].push(t);
    }
    return [
      { id: 'overdue' as const, label: 'Overdue — Action First', toneCls: 'bg-rose-50/90 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800/60', items: groups.overdue },
      { id: 'today' as const, label: 'Due Today', toneCls: 'bg-amber-50/90 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/60', items: groups.today },
      { id: 'upcoming' as const, label: 'Upcoming', toneCls: 'bg-[#EBF2FC] text-[#1E3A5F] border-[#C7D9F2] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700', items: groups.upcoming },
      { id: 'completed' as const, label: 'Completed', toneCls: 'bg-emerald-50/90 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/60', items: groups.completed },
    ].filter((g) => g.items.length > 0);
  }, [visibleTasks]);

  const partnerGroups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; customer?: Customer; leadId?: string | null; items: SmartTask[]; earliestDue: number }>();
    for (const t of visibleTasks) {
      const key = getEntityKey(t) || `internal:${t.id}`;
      const cust = t.customerId ? customerById.get(t.customerId) : undefined;
      const label = cust
        ? formatPartnerDisplayName(cust.firmName || cust.name)
        : t.entityName
          ? formatPartnerDisplayName(t.entityName)
          : 'General / Internal';
      const dueMs = new Date(t.dueDate).getTime() || Number.MAX_SAFE_INTEGER;
      if (!map.has(key)) {
        map.set(key, { key, label, customer: cust, leadId: t.leadId, items: [], earliestDue: dueMs });
      }
      const g = map.get(key)!;
      g.items.push(t);
      if (dueMs < g.earliestDue) g.earliestDue = dueMs;
    }
    return Array.from(map.values()).sort(
      (a, b) => b.items.length - a.items.length || a.earliestDue - b.earliestDue,
    );
  }, [visibleTasks, customerById]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [activeTab, myChip, allocatedView, intentFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmComplete = async (task: SmartTask) => {
    setBusyId(task.id);
    try {
      await completeSmartTask({
        task,
        completedByUserId: currentUserId,
        completedByName: currentUserName,
        completionNote: closingNote,
      });
      setCompletingTaskId(null);
      setClosingNote('');
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast('Task marked completed!', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to complete task.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSnooze = async (task: SmartTask, opt: '2h' | 'today5' | 'tmrw11' | 'plus2d', label: string) => {
    setBusyId(task.id);
    setSnoozeOpenId(null);
    try {
      await updateSmartTask(task.id, { dueDateIso: buildIstSnoozeIso(opt) }, task.assignedToUserId);
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast(`Rescheduled to ${label}.`, 'success');
    } catch {
      addToast('Failed to reschedule task.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReopen = async (task: SmartTask) => {
    setBusyId(task.id);
    try {
      await reopenSmartTask(task.id);
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast('Task reopened.', 'info');
    } catch {
      addToast('Failed to reopen task.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleNudge = async (task: SmartTask) => {
    setBusyId(task.id);
    try {
      const sent = await sendTaskNudgeNotification({
        task,
        senderUserId: currentUserId,
        senderName: currentUserName,
      });
      addToast(
        sent ? `Live nudge sent to ${formatOwnerShortName(task.assignedToName || 'executive')}!` : 'Reminder timestamp logged.',
        'success',
      );
      await refreshSmartTasks();
    } catch {
      addToast('Failed to send nudge.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (task: SmartTask) => {
    setBusyId(task.id);
    setConfirmDeleteId(null);
    try {
      await deleteSmartTask(task.id);
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast('Task deleted.', 'success');
    } catch {
      addToast('Failed to delete task.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkComplete = async () => {
    const targets = visibleTasks.filter((t) => selectedIds.has(t.id) && !t.completed);
    if (targets.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      await Promise.all(
        targets.map((task) =>
          completeSmartTask({
            task,
            completedByUserId: currentUserId,
            completedByName: currentUserName,
            completionNote: 'Completed via Task Command batch',
          }),
        ),
      );
      setSelectedIds(new Set());
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast(`Completed ${targets.length} task(s)!`, 'success');
    } catch {
      addToast('Some tasks could not be completed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkSnoozeTomorrow = async () => {
    const targets = visibleTasks.filter((t) => selectedIds.has(t.id) && !t.completed);
    if (targets.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const iso = buildIstSnoozeIso('tmrw11');
      await Promise.all(targets.map((t) => updateSmartTask(t.id, { dueDateIso: iso }, t.assignedToUserId)));
      setSelectedIds(new Set());
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast(`Rescheduled ${targets.length} task(s) to Tomorrow 11:00 AM IST.`, 'success');
    } catch {
      addToast('Failed to reschedule selected tasks.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const openEntityInCallMode = (t: SmartTask) => {
    if (t.customerId) navigate(`/call-mode?customerId=${t.customerId}`);
    else if (t.leadId) navigate(`/leads/call-mode?leadId=${t.leadId}`);
  };

  const handleWhatsApp = (cust: Customer, headline: string) => {
    const name = formatPartnerDisplayName(cust.firmName || cust.name);
    const bal = Math.max(0, Number(cust.outstandingBalance) || 0);
    const extra = bal > 0 ? ` Current balance: ${formatINR(bal)}.` : '';
    const url = buildWhatsAppUrl(
      cust.contact,
      `Namaste ${cust.personName || name}, following up from Madrosc Pharma regarding: ${headline}.${extra}`,
    );
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else addToast('No valid mobile number for WhatsApp', 'error');
  };

  const renderTaskRow = (t: SmartTask, hidePartnerPrefix = false) => {
    const parsed = parseTaskPresentation(t);
    const countdown = formatDueCountdown(t.dueDate, t.completed);
    const isCompleting = completingTaskId === t.id;
    const isBusy = busyId === t.id;
    const isSelected = selectedIds.has(t.id);
    const linkedCust = t.customerId ? customerById.get(t.customerId) : undefined;
    const dueBalance = Math.max(0, Number(linkedCust?.outstandingBalance) || 0);
    const entityKey = getEntityKey(t);
    const siblingCount = !t.completed && entityKey ? (pendingCountByEntity.get(entityKey) || 1) - 1 : 0;
    const cleanEntityName = t.entityName ? formatPartnerDisplayName(t.entityName) : null;
    const intentStyle = parsed.intent ? INTENT_META[parsed.intent] : null;
    const effectiveBorder = t.completed
      ? 'border-l-emerald-400'
      : intentStyle
        ? intentStyle.borderCls
        : countdown.tone === 'red'
          ? 'border-l-rose-500'
          : countdown.tone === 'amber'
            ? 'border-l-amber-400'
            : 'border-l-slate-300 dark:border-l-slate-700';

    return (
      <div
        key={t.id}
        className={`border-l-[3px] ${effectiveBorder} px-3.5 py-2.5 transition-colors space-y-2 ${
          isSelected
            ? 'bg-blue-50/70 dark:bg-blue-950/30'
            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {!t.completed && (
              <input
                type="checkbox"
                aria-label={`Select task ${parsed.headline}`}
                checked={isSelected}
                onChange={() => toggleSelect(t.id)}
                className="mt-1 size-3.5 rounded border-slate-300 dark:border-slate-600 accent-[#1D4ED8] cursor-pointer shrink-0"
              />
            )}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`text-[13px] font-semibold leading-snug ${
                    t.completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {parsed.headline}
                </span>

                {intentStyle && (
                  <span className={`rounded border px-1.5 py-[1px] text-[9.5px] font-bold ${intentStyle.badgeCls}`}>
                    {intentStyle.label}
                  </span>
                )}

                {t.priority !== 'Medium' && (
                  <span className={`rounded border px-1.5 py-[1px] text-[9.5px] font-bold ${PRIORITY_STYLES[t.priority]}`}>
                    {t.priority}
                  </span>
                )}

                <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-[1px] text-[9.5px] font-medium text-slate-600 dark:text-slate-300">
                  {parsed.displayCategory}
                </span>

                <span
                  className={`rounded-full px-2 py-[1px] text-[9.5px] font-bold tabular-nums ${
                    countdown.tone === 'red'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : countdown.tone === 'amber'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : countdown.tone === 'emerald'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {countdown.label}
                </span>

                {!hidePartnerPrefix && siblingCount > 0 && viewMode !== 'partner' && (
                  <button
                    type="button"
                    onClick={() => setViewMode('partner')}
                    title="Switch to By Partner view to bundle all tasks for this party"
                    className="rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/50 px-1.5 py-[1px] text-[9.5px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer"
                  >
                    +{siblingCount} more
                  </button>
                )}
              </div>

              {parsed.body && (
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug">
                  {parsed.body}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {!hidePartnerPrefix && cleanEntityName && (
                  linkedCust ? (
                    <button
                      type="button"
                      onClick={() => openDetailModal(linkedCust, 'profile')}
                      className="font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {cleanEntityName}
                    </button>
                  ) : (
                    <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                      {t.leadId ? 'Lead: ' : ''}{cleanEntityName}
                    </span>
                  )
                )}

                {dueBalance > 0 && !hidePartnerPrefix && (
                  <span className="rounded bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                    {formatLakhs(dueBalance)} due
                  </span>
                )}

                <span className="font-mono text-[10.5px]">
                  {new Date(t.dueDate).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: true,
                  })}
                </span>

                {(activeTab !== 'my_tasks' || (t.assignedToName && t.createdByUserId !== t.assignedToUserId)) && (
                  <span>
                    Owner: <strong className="text-slate-700 dark:text-slate-200">{formatOwnerShortName(t.assignedToName)}</strong>
                    {t.createdByName && t.createdByUserId !== t.assignedToUserId
                      ? ` · By ${formatOwnerShortName(t.createdByName)}`
                      : ''}
                  </span>
                )}
              </div>

              {t.completed && (t.completionNote || t.completedAt) && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                  Done
                  {t.completedAt
                    ? ` · ${new Date(t.completedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}`
                    : ''}
                  {t.completionNote ? ` — "${t.completionNote}"` : ''}
                </p>
              )}
            </div>
          </div>

          {/* Crisp Single-Row Action Cluster */}
          <div className="flex flex-wrap items-center gap-1 shrink-0">
            {(t.customerId || t.leadId) && (
              <button
                type="button"
                onClick={() => openEntityInCallMode(t)}
                title="Open in Call Mode"
                className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] px-2 text-[11px] font-semibold text-white cursor-pointer transition-colors"
              >
                <Phone className="size-3" />
                Call
              </button>
            )}

            {linkedCust && (
              <button
                type="button"
                onClick={() => handleWhatsApp(linkedCust, parsed.headline)}
                title="WhatsApp follow-up"
                className="inline-flex size-7 items-center justify-center rounded-md border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
              >
                <MessageSquare className="size-3.5" />
              </button>
            )}

            {!t.completed && (
              <div className="relative" ref={snoozeOpenId === t.id ? snoozeRef : undefined}>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setSnoozeOpenId(snoozeOpenId === t.id ? null : t.id)}
                  title="Snooze / Reschedule"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-semibold text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <AlarmClock className="size-3" />
                  <span className="hidden sm:inline">Snooze</span>
                </button>
                {snoozeOpenId === t.id && (
                  <div className="absolute right-0 top-8 z-40 w-44 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 text-xs shadow-xl">
                    <button
                      type="button"
                      onClick={() => void handleSnooze(t, '2h', '+2 hours')}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Clock className="size-3.5 text-amber-500" /> +2 Hours
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSnooze(t, 'today5', 'Today 5:00 PM IST')}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <CalendarClock className="size-3.5 text-blue-500" /> Today 5:00 PM
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSnooze(t, 'tmrw11', 'Tomorrow 11:00 AM IST')}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <CalendarClock className="size-3.5 text-indigo-500" /> Tmrw 11:00 AM
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSnooze(t, 'plus2d', '+2 days 11:00 AM IST')}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <CalendarClock className="size-3.5 text-slate-500" /> +2 Days (11 AM)
                    </button>
                  </div>
                )}
              </div>
            )}

            {!t.completed && t.assignedToUserId && t.assignedToUserId !== currentUserId && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleNudge(t)}
                title="Send live nudge notification"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2 text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
              >
                <BellRing className="size-3" />
                Nudge
              </button>
            )}

            {!t.completed ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setCompletingTaskId(isCompleting ? null : t.id);
                  setClosingNote('');
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 text-[11px] font-bold text-white cursor-pointer"
              >
                <CheckCircle2 className="size-3" />
                Done
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleReopen(t)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="size-3" />
                Reopen
              </button>
            )}

            <button
              type="button"
              onClick={() => openSmartTaskModal({ mode: 'edit', editingTask: t })}
              title="Edit / Reassign"
              className="inline-flex size-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 cursor-pointer"
            >
              <Pencil className="size-3.5" />
            </button>

            {isSuperAdmin && (
              confirmDeleteId === t.id ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDelete(t)}
                  onBlur={() => setConfirmDeleteId(null)}
                  className="inline-flex h-7 items-center rounded-md bg-rose-600 hover:bg-rose-700 px-2 text-[10.5px] font-bold text-white cursor-pointer"
                >
                  Confirm?
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(t.id)}
                  title="Delete task"
                  className="inline-flex size-7 items-center justify-center rounded-md border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 text-rose-600 hover:bg-rose-100 cursor-pointer"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )
            )}
          </div>
        </div>

        {/* Inline Closing Note Bar */}
        {isCompleting && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-2 text-xs ml-6">
            <input
              autoFocus
              type="text"
              value={closingNote}
              onChange={(e) => setClosingNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConfirmComplete(t);
                if (e.key === 'Escape') setCompletingTaskId(null);
              }}
              placeholder="Optional closing note (e.g., UTR received, replacement batch booked)..."
              className="flex-1 min-w-[200px] rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs focus:outline-none"
            />
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleConfirmComplete(t)}
              className="rounded-md bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              Confirm Done
            </button>
            <button
              type="button"
              onClick={() => setCompletingTaskId(null)}
              className="text-slate-500 hover:text-slate-800 px-2 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-20 w-full max-w-full min-w-0">
      {/* Executive Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Task Command Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Smart triage, IST snooze alarms, duplicate-retry grouping &amp; team accountability across Partner CRM &amp; Growth
          </p>
        </div>

        <button
          type="button"
          onClick={() => openSmartTaskModal()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-3.5 text-xs font-semibold text-white shadow-xs cursor-pointer transition-colors"
        >
          <Plus className="size-3.5" />
          New Task
        </button>
      </div>

      {/* Calm 4-Card Executive KPI Strip (Neutral Hairlines + 2px Top Accent) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab('my_tasks');
            setMyChip('pending');
            setIntentFilter(null);
          }}
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 text-left hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer shadow-xs"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-blue-500" />
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            My Pending
          </p>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">{kpis.myPending}</span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {kpis.dueToday} due today
            </span>
          </div>
          <p className="mt-1 text-[10.5px] text-slate-400 tabular-nums">
            {kpis.partnerTasks} partner · {kpis.leadTasks} growth
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('my_tasks');
            setMyChip('overdue');
            setIntentFilter(null);
          }}
          className={`relative overflow-hidden rounded-xl border p-3.5 text-left transition-all cursor-pointer shadow-xs ${
            kpis.overdueCritical > 0
              ? 'border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#0E1525] hover:border-rose-300'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525]'
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#BE123C] dark:bg-rose-500" />
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
            {kpis.overdueCritical > 0 && <AlertTriangle className="size-3 text-rose-600" />}
            Overdue Critical
          </p>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className={`text-2xl font-bold leading-none ${kpis.overdueCritical > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
              {kpis.overdueCritical}
            </span>
            <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {kpis.overdueExposure > 0 ? `${formatLakhs(kpis.overdueExposure)} dues` : 'Action needed'}
            </span>
          </div>
          <p className="mt-1 text-[10.5px] text-slate-400">
            Click to focus overdue SLA queue
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('allocated');
            setAllocatedView('pending');
            setIntentFilter(null);
          }}
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 text-left hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer shadow-xs"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600 dark:bg-indigo-400" />
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Allocated by Me
          </p>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">
              {kpis.allocatedPending}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              pending
            </span>
          </div>
          <p className="mt-1 text-[10.5px] text-slate-400 tabular-nums">
            {kpis.allocatedDone} delegated task(s) closed
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('my_tasks');
            setMyChip('completed');
            setIntentFilter(null);
          }}
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 text-left hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer shadow-xs"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Completed Today
          </p>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 leading-none">
              {kpis.completedToday}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              IST today
            </span>
          </div>
          <p className="mt-1 text-[10.5px] text-slate-400">
            Tap to review closed notes
          </p>
        </button>
      </div>

      {/* Primary Tabs + Smart View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('my_tasks');
              setAssigneeFilter('ALL');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              activeTab === 'my_tasks'
                ? 'bg-[#0F1E3D] text-white dark:bg-blue-600 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Clock className="size-3.5" />
            My Tasks ({myTasksCount})
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('allocated');
              setAssigneeFilter('ALL');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              activeTab === 'allocated'
                ? 'bg-[#0F1E3D] text-white dark:bg-blue-600 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Send className="size-3.5" />
            Allocated ({kpis.allocatedPending} · {kpis.allocatedDone} done)
          </button>

          {isManager && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('team');
                setAssigneeFilter('ALL');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                activeTab === 'team'
                  ? 'bg-[#0F1E3D] text-white dark:bg-blue-600 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="size-3.5" />
              All Team
            </button>
          )}
        </div>

        {/* View Mode: Timeline / By Partner / Flat List */}
        <div
          role="group"
          aria-label="Task layout view"
          className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-semibold"
        >
          {(
            [
              { id: 'timeline', label: 'Timeline', Icon: Layers },
              { id: 'partner', label: 'By Partner', Icon: Building2 },
              { id: 'list', label: 'List', Icon: List },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setViewMode(id)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                viewMode === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <Icon className="size-3" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Team Scorecard Strip (All Team tab) */}
      {activeTab === 'team' && isManager && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAssigneeFilter('ALL')}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
              assigneeFilter === 'ALL'
                ? 'border-[#1D4ED8] bg-blue-50 text-[#1E3A8A] dark:bg-blue-950/40 dark:text-blue-200'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] text-foreground'
            }`}
          >
            All Team
          </button>
          {execScorecard.map((ex) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => setAssigneeFilter(assigneeFilter === ex.id ? 'ALL' : ex.id)}
              className={`rounded-xl border px-3 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                assigneeFilter === ex.id
                  ? 'border-[#1D4ED8] bg-blue-50 dark:bg-blue-950/40'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <p className="font-bold text-slate-900 dark:text-white">{ex.name}</p>
              <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                {ex.pending} pending
                {ex.overdue > 0 ? <span className="text-rose-600 font-bold"> · {ex.overdue} late</span> : null}
                <span className="text-emerald-600"> · {ex.doneToday} done</span>
              </p>
            </button>
          ))}
        </div>
      )}

      {/* Filter & Intent Triage Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 space-y-2 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {activeTab === 'my_tasks' &&
              (
                [
                  { id: 'pending', label: 'All Pending' },
                  { id: 'overdue', label: 'Overdue' },
                  { id: 'today', label: 'Due Today' },
                  { id: 'upcoming', label: 'Upcoming' },
                  { id: 'completed', label: 'Completed' },
                ] as { id: StatusChip; label: string }[]
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setMyChip(chip.id)}
                  className={`rounded-md border px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
                    myChip === chip.id
                      ? 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-blue-600 dark:bg-blue-600'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {chip.label}
                </button>
              ))}

            {activeTab === 'allocated' && (
              <>
                <button
                  type="button"
                  onClick={() => setAllocatedView('pending')}
                  className={`rounded-md border px-2.5 py-1 font-semibold cursor-pointer ${
                    allocatedView === 'pending'
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Pending ({kpis.allocatedPending})
                </button>
                <button
                  type="button"
                  onClick={() => setAllocatedView('completed')}
                  className={`rounded-md border px-2.5 py-1 font-semibold cursor-pointer ${
                    allocatedView === 'completed'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Done ({kpis.allocatedDone})
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search task, firm, owner..."
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-7 text-xs focus:border-blue-500 focus:outline-none w-52"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'All' | SmartTaskPriority)}
              className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium cursor-pointer"
            >
              <option value="All">All Priorities</option>
              <option value="Urgent">Urgent</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            {activeTab === 'allocated' && (
              <select
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium cursor-pointer"
              >
                <option value="ALL">All Assignees</option>
                {teamMembers.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {formatOwnerShortName(m.displayName)}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Smart Intent Quick-Triage Strip */}
        {(intentCounts.quality > 0 || intentCounts.collection > 0 || intentCounts.order > 0 || intentCounts.retry > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 dark:border-slate-800 pt-2 text-[11px]">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Smart Focus:
            </span>
            {intentCounts.quality > 0 && (
              <button
                type="button"
                onClick={() => setIntentFilter(intentFilter === 'quality' ? null : 'quality')}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold cursor-pointer tabular-nums ${
                  intentFilter === 'quality'
                    ? 'bg-rose-600 border-rose-600 text-white'
                    : 'border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                <ShieldAlert className="size-3" /> Quality / Batch ({intentCounts.quality})
              </button>
            )}
            {intentCounts.collection > 0 && (
              <button
                type="button"
                onClick={() => setIntentFilter(intentFilter === 'collection' ? null : 'collection')}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold cursor-pointer tabular-nums ${
                  intentFilter === 'collection'
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <Wallet className="size-3" /> Collections ({intentCounts.collection})
              </button>
            )}
            {intentCounts.order > 0 && (
              <button
                type="button"
                onClick={() => setIntentFilter(intentFilter === 'order' ? null : 'order')}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold cursor-pointer tabular-nums ${
                  intentFilter === 'order'
                    ? 'bg-indigo-600 border-indigo-600 text-white'
                    : 'border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300'
                }`}
              >
                <ExternalLink className="size-3" /> Orders / Sales ({intentCounts.order})
              </button>
            )}
            {intentCounts.retry > 0 && (
              <button
                type="button"
                onClick={() => setIntentFilter(intentFilter === 'retry' ? null : 'retry')}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold cursor-pointer tabular-nums ${
                  intentFilter === 'retry'
                    ? 'bg-slate-800 border-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Phone className="size-3" /> Retry Calls ({intentCounts.retry})
              </button>
            )}
            {intentFilter && (
              <button
                type="button"
                onClick={() => setIntentFilter(null)}
                className="text-[10.5px] font-semibold text-blue-600 dark:text-blue-400 hover:underline px-1 cursor-pointer"
              >
                Clear focus
              </button>
            )}
          </div>
        )}
      </div>

      {/* Empty State */}
      {visibleTasks.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-12 text-center space-y-1.5 shadow-xs">
          <CheckCircle2 className="size-8 text-emerald-500 mx-auto" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">No tasks match this view</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click &ldquo;+ New Task&rdquo; to schedule a follow-up or delegate to your team.
          </p>
        </div>
      ) : viewMode === 'timeline' ? (
        <div className="space-y-3.5">
          {timelineGroups.map((group) => (
            <div
              key={group.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs"
            >
              <div className={`flex items-center justify-between px-4 py-2 rounded-t-xl border-b text-[11px] font-bold uppercase tracking-wider ${group.toneCls}`}>
                <span>{group.label}</span>
                <span className="rounded-full bg-white/70 dark:bg-slate-900/50 px-2 py-0.5 text-[10px] tabular-nums">
                  {group.items.length}
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {group.items.map((t) => renderTaskRow(t))}
              </div>
            </div>
          ))}
        </div>
      ) : viewMode === 'partner' ? (
        <div className="space-y-3.5">
          {partnerGroups.map((pg) => {
            const dueBal = Math.max(0, Number(pg.customer?.outstandingBalance) || 0);
            const openCount = pg.items.filter((i) => !i.completed).length;
            return (
              <div
                key={pg.key}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-t-xl border-b border-[#C7D9F2] dark:border-slate-700 bg-[#EBF2FC] dark:bg-slate-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`flex size-7 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold ${getMonogramClasses(
                        pg.customer?.tier,
                      )}`}
                    >
                      {getPartnerMonogram(pg.label)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {pg.customer ? (
                          <button
                            type="button"
                            onClick={() => openDetailModal(pg.customer!, 'profile')}
                            className="text-xs font-bold text-[#1E3A5F] dark:text-white hover:underline cursor-pointer truncate"
                          >
                            {pg.label}
                          </button>
                        ) : (
                          <span className="text-xs font-bold text-[#1E3A5F] dark:text-white truncate">
                            {pg.label}
                          </span>
                        )}
                        <span className="rounded-full bg-white/80 dark:bg-slate-900/60 px-2 py-0.5 text-[10px] font-bold text-[#1E3A5F] dark:text-slate-200 tabular-nums">
                          {openCount} open
                        </span>
                        {dueBal > 0 && (
                          <span className="rounded bg-rose-100 dark:bg-rose-950/60 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                            {formatLakhs(dueBal)} due
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {(pg.customer || pg.leadId) && (
                    <button
                      type="button"
                      onClick={() =>
                        pg.customer
                          ? navigate(`/call-mode?customerId=${pg.customer.id}`)
                          : navigate(`/leads/call-mode?leadId=${pg.leadId}`)
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <Phone className="size-3" />
                      Handle All in 1 Call
                    </button>
                  )}
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pg.items.map((t) => renderTaskRow(t, true))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
          {visibleTasks.map((t) => renderTaskRow(t))}
        </div>
      )}

      {/* Floating Batch Action Bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,540px)] bg-[#0F1E3D] dark:bg-slate-900 text-white border border-slate-700 rounded-2xl shadow-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-bold tabular-nums">
              {selectedIds.size} Selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-xs text-slate-300 hover:text-white underline cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkSnoozeTomorrow()}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <AlarmClock className="size-3.5 text-amber-400" />
              Snooze Tmrw
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkComplete()}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="size-3.5" />
              Mark All Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TasksCommandCenterPage;
