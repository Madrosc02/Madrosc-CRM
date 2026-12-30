import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlarmClock,
  AlertTriangle,
  Bell,
  BellRing,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Kanban,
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
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useLeads } from '../contexts/LeadsContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useNotifications } from '../components/notifications/GlobalNotificationCenter';
import {
  buildFutureLocalDateTime,
  emitScheduleUpdated,
  formatCallbackIst,
  localDateTimeToIso,
} from '../components/common/FollowUpDateTimePicker';
import { formatINR, formatLakhs } from '../lib/currencyFormat';
import {
  formatOwnerShortName,
  formatPartnerDisplayName,
  getMonogramClasses,
  getPartnerMonogram,
} from '../lib/partnerDisplay';
import {
  completeSmartTask,
  createSmartTask,
  deleteSmartTask,
  reopenSmartTask,
  sendTaskNudgeNotification,
  updateSmartTask,
} from '../services/smartTasksApi';
import {
  buildIstSnoozeIso,
  findDuplicateOpenTasks,
  getTaskEntityKey,
  getTaskTimeBucket,
  isAllocatedByMe,
  isCompletedTodayIst,
  isStrictlyAssignedToMe,
  isUnassignedTask,
  needsAdminNudge,
  parseTaskPresentation,
  type TaskIntentTag,
} from '../lib/smartTaskUtils';
import {
  getActiveWorkspaceFromPath,
  matchesActiveWorkspace,
} from '../lib/smartNotificationEngine';
import { buildWhatsAppUrl } from '../utils';
import type { Customer, Lead } from '../types';
import type { SmartTask, SmartTaskPriority } from '../types/notifications';

type PrimaryTab = 'my_tasks' | 'allocated' | 'unassigned' | 'team';
type StatusChip = 'pending' | 'overdue' | 'today' | 'upcoming' | 'completed' | 'completed_today' | 'all';
type ViewMode = 'timeline' | 'board' | 'partner' | 'list';
type WorkspaceFilter = 'all' | 'partner_crm' | 'leads_acquisition';

const PRIORITY_STYLES: Record<SmartTaskPriority, string> = {
  Urgent: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  High: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  Medium: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-300',
  Low: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const INTENT_META: Record<Exclude<TaskIntentTag, null>, { label: string; badgeCls: string; borderCls: string }> = {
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

export const TasksCommandCenterPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { customers, openDetailModal } = useApp();
  const { leads, acquisitionTasks, updateAcquisitionTaskStatus } = useLeads();
  const { user, userDisplayName, userRole, enterpriseRole } = useAuth();
  const { addToast } = useToast();
  const {
    smartTasks,
    teamMembers,
    refreshSmartTasks,
    openSmartTaskModal,
    openQuickCallbackForTask,
  } = useNotifications();

  const routeWorkspace = getActiveWorkspaceFromPath(location.pathname);
  const isGrowthTheme = routeWorkspace === 'leads_acquisition';

  const currentUserId = user?.id || null;
  const currentUserName = userDisplayName || user?.email?.split('@')[0] || 'User';
  const isSuperAdmin =
    enterpriseRole === 'super_admin' ||
    (user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com';
  // Fixed: also recognize userRole === 'admin' | 'manager' so secondary Admins see All Team!
  const isManager =
    isSuperAdmin ||
    enterpriseRole === 'sales_manager' ||
    userRole === 'admin' ||
    userRole === 'manager';

  const initialTab = (searchParams.get('tab') as PrimaryTab | null) || 'my_tasks';
  const [activeTab, setActiveTab] = useState<PrimaryTab>(
    (initialTab === 'team' || initialTab === 'unassigned') && !isManager
      ? 'my_tasks'
      : initialTab,
  );
  const [statusChip, setStatusChip] = useState<StatusChip>('pending');
  const [wsFilter, setWsFilter] = useState<WorkspaceFilter>(isManager ? 'all' : routeWorkspace);
  const [intentFilter, setIntentFilter] = useState<TaskIntentTag>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('timeline');
  const [priorityFilter, setPriorityFilter] = useState<'All' | SmartTaskPriority>('All');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Quick-add bar state
  const [quickTitle, setQuickTitle] = useState('');
  const [quickAssigneeId, setQuickAssigneeId] = useState<string>('SELF');
  const [quickBusy, setQuickBusy] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [closingNote, setClosingNote] = useState('');
  const [snoozeOpenId, setSnoozeOpenId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(() => searchParams.get('taskId'));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [showLegacyBridge, setShowLegacyBridge] = useState(false);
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

  // Keep workspace filter synced when non-admin switches between /tasks and /leads/tasks
  useEffect(() => {
    if (!isManager) {
      setWsFilter(routeWorkspace);
    }
  }, [routeWorkspace, isManager]);

  const customerById = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

  const leadById = useMemo(() => {
    const map = new Map<string, Lead>();
    for (const l of leads) map.set(l.id, l);
    return map;
  }, [leads]);

  const wsScopedAllTasks = useMemo(() => {
    if (wsFilter === 'all') return smartTasks;
    return smartTasks.filter((t) => matchesActiveWorkspace(t.workspace, wsFilter));
  }, [smartTasks, wsFilter]);

  // Open legacy acquisition_tasks bridge (read-only/completable so zero old tasks disappear)
  const openLegacyTasks = useMemo(
    () => acquisitionTasks.filter((t) => t.status !== 'Completed'),
    [acquisitionTasks],
  );

  // Duplicate open callback groups for 1-click Merge cleanup
  const duplicateGroups = useMemo(
    () => findDuplicateOpenTasks(wsScopedAllTasks),
    [wsScopedAllTasks],
  );
  const totalDuplicatesCount = useMemo(
    () => duplicateGroups.reduce((acc, g) => acc + g.duplicates.length, 0),
    [duplicateGroups],
  );

  const pendingCountByEntity = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of wsScopedAllTasks) {
      if (t.completed) continue;
      const key = getTaskEntityKey(t);
      if (key) map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [wsScopedAllTasks]);

  // Strictly separated KPI buckets: My Tasks vs Allocated vs Unassigned vs All Team
  const kpis = useMemo(() => {
    const nowMs = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endTodayMs = endOfToday.getTime();

    const myPending = wsScopedAllTasks.filter(
      (t) => isStrictlyAssignedToMe(t, currentUserId, currentUserName) && !t.completed,
    );
    const myOverdue = myPending.filter((t) => new Date(t.dueDate).getTime() < nowMs).length;
    const myDueToday = myPending.filter((t) => {
      const ms = new Date(t.dueDate).getTime();
      return ms >= nowMs && ms <= endTodayMs;
    }).length;
    const myPartner = myPending.filter((t) => Boolean(t.customerId) || t.workspace === 'partner_crm').length;
    const myGrowth = myPending.filter((t) => Boolean(t.leadId) || t.workspace === 'leads_acquisition').length;

    const allocatedPending = wsScopedAllTasks.filter(
      (t) => isAllocatedByMe(t, currentUserId, currentUserName) && !t.completed,
    ).length;
    const allocatedDone = wsScopedAllTasks.filter(
      (t) => isAllocatedByMe(t, currentUserId, currentUserName) && t.completed,
    ).length;

    const unassignedPending = wsScopedAllTasks.filter(
      (t) => isUnassignedTask(t) && !t.completed,
    ).length;

    const teamPendingTasks = wsScopedAllTasks.filter((t) => !t.completed);
    const teamOverdueTasks = teamPendingTasks.filter((t) => new Date(t.dueDate).getTime() < nowMs);

    const exposureSource = isManager ? teamOverdueTasks : myPending.filter((t) => new Date(t.dueDate).getTime() < nowMs);
    const seenCust = new Set<string>();
    let overdueExposure = 0;
    for (const t of exposureSource) {
      if (t.customerId && !seenCust.has(t.customerId)) {
        seenCust.add(t.customerId);
        const bal = Number(customerById.get(t.customerId)?.outstandingBalance) || 0;
        if (bal > 0) overdueExposure += bal;
      }
    }

    const completedToday = wsScopedAllTasks.filter((t) => {
      if (!isCompletedTodayIst(t, nowMs)) return false;
      if (isManager) return true;
      return (
        isStrictlyAssignedToMe(t, currentUserId, currentUserName) ||
        isAllocatedByMe(t, currentUserId, currentUserName)
      );
    }).length;

    const nudgeableCount = isManager
      ? wsScopedAllTasks.filter((t) => needsAdminNudge(t, currentUserId, nowMs)).length
      : 0;

    return {
      myPendingCount: myPending.length,
      myOverdue,
      myDueToday,
      myPartner,
      myGrowth,
      allocatedPending,
      allocatedDone,
      unassignedPending,
      teamPendingCount: teamPendingTasks.length,
      teamOverdueCount: teamOverdueTasks.length,
      overdueExposure,
      completedToday,
      nudgeableCount,
    };
  }, [wsScopedAllTasks, currentUserId, currentUserName, isManager, customerById]);

  const execScorecard = useMemo(() => {
    const nowMs = Date.now();
    const map = new Map<string, { name: string; isMe: boolean; pending: number; overdue: number; doneToday: number }>();
    for (const m of teamMembers) {
      map.set(m.userId, {
        name: formatOwnerShortName(m.displayName),
        isMe: m.userId === currentUserId,
        pending: 0,
        overdue: 0,
        doneToday: 0,
      });
    }
    for (const t of wsScopedAllTasks) {
      const key = t.assignedToUserId || (isUnassignedTask(t) ? 'unassigned' : `name:${t.assignedToName}`);
      if (!map.has(key)) {
        map.set(key, {
          name: isUnassignedTask(t) ? 'Unassigned' : formatOwnerShortName(t.assignedToName),
          isMe: key === currentUserId,
          pending: 0,
          overdue: 0,
          doneToday: 0,
        });
      }
      const entry = map.get(key)!;
      if (t.completed) {
        if (isCompletedTodayIst(t, nowMs)) entry.doneToday += 1;
      } else {
        entry.pending += 1;
        if (new Date(t.dueDate).getTime() < nowMs) entry.overdue += 1;
      }
    }
    return Array.from(map.entries())
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => Number(b.isMe) - Number(a.isMe) || b.overdue - a.overdue || b.pending - a.pending);
  }, [teamMembers, wsScopedAllTasks, currentUserId]);

  const baseTabTasks = useMemo(() => {
    const nowMs = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endTodayMs = endOfToday.getTime();
    const q = search.trim().toLowerCase();

    return wsScopedAllTasks.filter((t) => {
      if (activeTab === 'my_tasks') {
        if (!isStrictlyAssignedToMe(t, currentUserId, currentUserName)) return false;
      } else if (activeTab === 'allocated') {
        if (!isAllocatedByMe(t, currentUserId, currentUserName)) return false;
        if (assigneeFilter !== 'ALL' && (t.assignedToUserId || 'unassigned') !== assigneeFilter) return false;
      } else if (activeTab === 'unassigned') {
        if (!isUnassignedTask(t)) return false;
      } else if (activeTab === 'team') {
        if (assigneeFilter !== 'ALL') {
          const tKey = t.assignedToUserId || (isUnassignedTask(t) ? 'unassigned' : `name:${t.assignedToName}`);
          if (tKey !== assigneeFilter) return false;
        }
      }

      // Unified status chip works consistently across ALL 4 tabs!
      if (statusChip === 'pending' && t.completed) return false;
      if (statusChip === 'completed' && !t.completed) return false;
      if (statusChip === 'completed_today' && !isCompletedTodayIst(t, nowMs)) return false;
      if (statusChip === 'overdue') {
        if (t.completed || new Date(t.dueDate).getTime() >= nowMs) return false;
      }
      if (statusChip === 'today') {
        const ms = new Date(t.dueDate).getTime();
        if (t.completed || ms < nowMs || ms > endTodayMs) return false;
      }
      if (statusChip === 'upcoming') {
        if (t.completed || new Date(t.dueDate).getTime() <= endTodayMs) return false;
      }

      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.title || ''} ${t.task} ${t.entityName || ''} ${t.assignedToName || ''} ${t.createdByName || ''} ${t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [wsScopedAllTasks, activeTab, statusChip, assigneeFilter, priorityFilter, search, currentUserId, currentUserName]);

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
      groups[getTaskTimeBucket(t, nowMs, endTodayMs)].push(t);
    }
    return {
      overdue: groups.overdue,
      today: groups.today,
      upcoming: groups.upcoming,
      completed: groups.completed,
      sections: [
        { id: 'overdue' as const, label: 'Overdue — Action First', toneCls: 'bg-rose-50/90 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800/60', items: groups.overdue },
        { id: 'today' as const, label: 'Due Today', toneCls: 'bg-amber-50/90 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/60', items: groups.today },
        { id: 'upcoming' as const, label: 'Upcoming', toneCls: 'bg-[#EBF2FC] text-[#1E3A5F] border-[#C7D9F2] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700', items: groups.upcoming },
        { id: 'completed' as const, label: 'Completed', toneCls: 'bg-emerald-50/90 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/60', items: groups.completed },
      ].filter((g) => g.items.length > 0),
    };
  }, [visibleTasks]);

  const partnerGroups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; customer?: Customer; lead?: Lead; items: SmartTask[]; earliestDue: number }>();
    for (const t of visibleTasks) {
      const key = getTaskEntityKey(t) || `internal:${t.id}`;
      const cust = t.customerId ? customerById.get(t.customerId) : undefined;
      const lead = t.leadId ? leadById.get(t.leadId) : undefined;
      const label = cust
        ? formatPartnerDisplayName(cust.firmName || cust.name)
        : lead
          ? formatPartnerDisplayName(lead.firmName)
          : t.entityName
            ? formatPartnerDisplayName(t.entityName)
            : 'General / Internal';
      const dueMs = new Date(t.dueDate).getTime() || Number.MAX_SAFE_INTEGER;
      if (!map.has(key)) {
        map.set(key, { key, label, customer: cust, lead, items: [], earliestDue: dueMs });
      }
      const g = map.get(key)!;
      g.items.push(t);
      if (dueMs < g.earliestDue) g.earliestDue = dueMs;
    }
    return Array.from(map.values()).sort(
      (a, b) => b.items.length - a.items.length || a.earliestDue - b.earliestDue,
    );
  }, [visibleTasks, customerById, leadById]);

  const detailTask = useMemo(
    () => (detailTaskId ? smartTasks.find((t) => t.id === detailTaskId) || null : null),
    [detailTaskId, smartTasks],
  );

  useEffect(() => {
    setSelectedIds(new Set());
  }, [activeTab, statusChip, intentFilter, wsFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickTitle.trim();
    if (!cleaned || quickBusy) return;
    setQuickBusy(true);
    try {
      const assignee =
        quickAssigneeId === 'SELF'
          ? { userId: currentUserId, name: currentUserName, isMgmt: isManager }
          : (() => {
              const m = teamMembers.find((tm) => tm.userId === quickAssigneeId);
              return m
                ? { userId: m.userId, name: m.displayName, isMgmt: m.isManagement }
                : { userId: currentUserId, name: currentUserName, isMgmt: isManager };
            })();
      const dueIso = localDateTimeToIso(
        buildFutureLocalDateTime({ addMinutes: 60, respectBusinessHours: true }),
      )!;
      await createSmartTask({
        title: cleaned,
        description: cleaned,
        priority: 'Medium',
        category: 'Internal / Admin',
        workspace: wsFilter === 'leads_acquisition' ? 'leads_acquisition' : routeWorkspace,
        dueDateIso: dueIso,
        assignedToUserId: assignee.userId,
        assignedToName: assignee.name,
        assignedToRole: assignee.isMgmt ? 'Admin / Management' : 'Executive',
        createdByUserId: currentUserId,
        createdByName: currentUserName,
      });
      setQuickTitle('');
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast(
        assignee.userId && assignee.userId !== currentUserId
          ? `Delegated to ${formatOwnerShortName(assignee.name)} (alert sent!)`
          : `Added to My Tasks · Due ${formatCallbackIst(dueIso)}`,
        'success',
      );
    } catch (err: any) {
      addToast(err?.message || 'Could not create task.', 'error');
    } finally {
      setQuickBusy(false);
    }
  };

  const handleInlineReassign = async (task: SmartTask, targetUserId: string) => {
    if (!targetUserId || task.assignedToUserId === targetUserId) return;
    const member = teamMembers.find((m) => m.userId === targetUserId);
    if (!member) return;
    setBusyId(task.id);
    try {
      await updateSmartTask(
        task.id,
        {
          assignedToUserId: member.userId,
          assignedToName: member.displayName,
          assignedToRole: member.isManagement ? 'Admin / Management' : 'Executive',
          createdByUserId: currentUserId,
          createdByName: currentUserName,
        },
        task.assignedToUserId,
      );
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast(`Assigned to ${formatOwnerShortName(member.displayName)} (live alert sent!).`, 'success');
    } catch {
      addToast('Failed to reassign task.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleMergeDuplicates = async () => {
    if (duplicateGroups.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const toClose = duplicateGroups.flatMap((g) => g.duplicates);
      await Promise.all(
        toClose.map((dup) =>
          completeSmartTask({
            task: dup,
            completedByUserId: currentUserId,
            completedByName: currentUserName,
            completionNote: 'Auto-merged duplicate callback task (kept newest)',
          }),
        ),
      );
      emitScheduleUpdated();
      await refreshSmartTasks();
      addToast(`Merged & closed ${toClose.length} duplicate callback task(s).`, 'success');
    } catch {
      addToast('Could not merge all duplicate tasks.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkNudgeOverdue = async () => {
    const targets = wsScopedAllTasks.filter((t) => needsAdminNudge(t, currentUserId));
    if (targets.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        targets.map((t) =>
          sendTaskNudgeNotification({
            task: t,
            senderUserId: currentUserId,
            senderName: currentUserName,
          }),
        ),
      );
      const sentCount = results.filter((r) => r.status === 'fulfilled' && r.value).length;
      await refreshSmartTasks();
      addToast(`Sent live nudges for ${sentCount || targets.length} overdue task(s).`, 'success');
    } finally {
      setBulkBusy(false);
    }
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
    if (detailTaskId === task.id) setDetailTaskId(null);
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

  const handleWhatsAppEntity = (phone: string, label: string, headline: string, extraBal = 0) => {
    const extra = extraBal > 0 ? ` Current balance: ${formatINR(extraBal)}.` : '';
    const url = buildWhatsAppUrl(
      phone,
      `Namaste ${label}, following up from Madrosc Pharma regarding: ${headline}.${extra}`,
    );
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else addToast('No valid mobile number for WhatsApp', 'error');
  };

  const renderTaskRow = (t: SmartTask, options?: { hidePartnerPrefix?: boolean; compact?: boolean }) => {
    const hidePartnerPrefix = Boolean(options?.hidePartnerPrefix);
    const compact = Boolean(options?.compact);
    const parsed = parseTaskPresentation(t);
    const countdown = formatDueCountdown(t.dueDate, t.completed);
    const isCompleting = completingTaskId === t.id;
    const isBusy = busyId === t.id;
    const isSelected = selectedIds.has(t.id);
    const linkedCust = t.customerId ? customerById.get(t.customerId) : undefined;
    const linkedLead = t.leadId ? leadById.get(t.leadId) : undefined;
    const phone = linkedCust?.contact || linkedCust?.phone || linkedLead?.phoneNormalized || '';
    const dueBalance = Math.max(0, Number(linkedCust?.outstandingBalance) || 0);
    const entityKey = getTaskEntityKey(t);
    const siblingCount = !t.completed && entityKey ? (pendingCountByEntity.get(entityKey) || 1) - 1 : 0;
    const cleanEntityName = t.entityName
      ? formatPartnerDisplayName(t.entityName)
      : linkedLead
        ? formatPartnerDisplayName(linkedLead.firmName)
        : linkedCust
          ? formatPartnerDisplayName(linkedCust.firmName || linkedCust.name)
          : null;
    const intentStyle = parsed.intent ? INTENT_META[parsed.intent] : null;
    const isTaggedToMe = isStrictlyAssignedToMe(t, currentUserId, currentUserName);
    const isOrphan = isUnassignedTask(t);
    const staleNudge = isManager && needsAdminNudge(t, currentUserId);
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
        className={`border-l-[3px] ${effectiveBorder} ${compact ? 'px-3 py-2' : 'px-3.5 py-2.5'} transition-colors space-y-1.5 ${
          isSelected
            ? 'bg-blue-50/70 dark:bg-blue-950/30'
            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            {!t.completed && !compact && (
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
                <button
                  type="button"
                  onClick={() => setDetailTaskId(t.id)}
                  className={`text-left text-[13px] font-semibold leading-snug hover:underline cursor-pointer ${
                    t.completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {parsed.headline}
                </button>

                {isTaggedToMe && activeTab === 'team' && (
                  <span className="rounded bg-blue-100 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800 px-1.5 py-[1px] text-[9.5px] font-bold text-blue-800 dark:text-blue-200">
                    Tagged to Me
                  </span>
                )}

                {isOrphan && (
                  <span className="rounded bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 px-1.5 py-[1px] text-[9.5px] font-bold text-amber-800 dark:text-amber-300">
                    Unassigned
                  </span>
                )}

                {staleNudge && (
                  <span className="rounded bg-rose-100 dark:bg-rose-950/60 px-1.5 py-[1px] text-[9.5px] font-bold text-rose-700 dark:text-rose-300">
                    Needs Nudge
                  </span>
                )}

                {!compact && intentStyle && (
                  <span className={`rounded border px-1.5 py-[1px] text-[9.5px] font-bold ${intentStyle.badgeCls}`}>
                    {intentStyle.label}
                  </span>
                )}

                {t.priority !== 'Medium' && (
                  <span className={`rounded border px-1.5 py-[1px] text-[9.5px] font-bold ${PRIORITY_STYLES[t.priority]}`}>
                    {t.priority}
                  </span>
                )}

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

                {!compact && !hidePartnerPrefix && siblingCount > 0 && viewMode !== 'partner' && (
                  <button
                    type="button"
                    onClick={() => setViewMode('partner')}
                    className="rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/50 px-1.5 py-[1px] text-[9.5px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer"
                  >
                    +{siblingCount} sibling
                  </button>
                )}
              </div>

              {!compact && parsed.body && (
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2">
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
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {t.leadId ? 'Lead: ' : ''}{cleanEntityName}
                    </span>
                  )
                )}

                {linkedLead && !compact && (linkedLead.district || linkedLead.state) && (
                  <span className="text-[10.5px]">
                    {[linkedLead.district, linkedLead.state].filter(Boolean).join(', ')}
                  </span>
                )}

                {dueBalance > 0 && !hidePartnerPrefix && (
                  <span className="rounded bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                    {formatLakhs(dueBalance)} due
                  </span>
                )}

                <span className="font-mono text-[10.5px]">
                  {formatCallbackIst(t.dueDate)}
                </span>

                <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0 text-[9.5px] font-medium text-slate-600 dark:text-slate-300">
                  {t.workspace === 'leads_acquisition' ? 'Growth' : t.workspace === 'general' ? 'Internal' : 'Partner'}
                </span>

                {/* Inline 1-Click Reassign Dropdown for Admin / Manager */}
                {isManager && !t.completed && teamMembers.length > 0 && !compact ? (
                  <span className="inline-flex items-center gap-1">
                    <select
                      aria-label={`Assign task ${parsed.headline}`}
                      disabled={isBusy}
                      value={t.assignedToUserId || ''}
                      onChange={(e) => void handleInlineReassign(t, e.target.value)}
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">Unassigned</option>
                      {teamMembers.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.userId === currentUserId ? `Me (${formatOwnerShortName(m.displayName)})` : formatOwnerShortName(m.displayName)}
                        </option>
                      ))}
                    </select>
                  </span>
                ) : (
                  (activeTab !== 'my_tasks' || isOrphan) && (
                    <span>
                      Owner: <strong className="text-slate-700 dark:text-slate-200">{isOrphan ? 'Unassigned' : formatOwnerShortName(t.assignedToName)}</strong>
                    </span>
                  )
                )}

                {t.reminderNotifiedAt && !t.completed && (
                  <span title={`Alarm fired at ${formatCallbackIst(t.reminderNotifiedAt)}`} className="inline-flex items-center gap-0.5 text-[10px] text-emerald-700 dark:text-emerald-400">
                    <Bell className="size-2.5" /> Notified
                  </span>
                )}
              </div>

              {t.completed && (t.completionNote || t.completedAt) && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                  Done
                  {t.completedAt ? ` · ${formatCallbackIst(t.completedAt)}` : ''}
                  {t.completionNote ? ` — "${t.completionNote}"` : ''}
                </p>
              )}
            </div>
          </div>

          {/* Crisp Single-Row Action Cluster */}
          <div className="flex flex-wrap items-center gap-1 shrink-0">
            {isOrphan && !t.completed && currentUserId && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleInlineReassign(t, currentUserId)}
                title="Claim this unassigned task into My Tasks"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2 text-[10.5px] font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 cursor-pointer"
              >
                <UserPlus className="size-3" />
                Claim
              </button>
            )}

            {(t.customerId || t.leadId) && (
              <button
                type="button"
                onClick={() => openQuickCallbackForTask(t, phone)}
                title="Handle call right here (stays on Tasks screen)"
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-white cursor-pointer transition-colors ${
                  t.leadId
                    ? 'bg-[#0F6B54] hover:bg-[#0D5B47]'
                    : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                }`}
              >
                <Phone className="size-3" />
                Call
              </button>
            )}

            {phone && !compact && (
              <button
                type="button"
                onClick={() =>
                  handleWhatsAppEntity(
                    phone,
                    linkedCust?.personName || linkedLead?.contactPerson || cleanEntityName || 'Partner',
                    parsed.headline,
                    dueBalance,
                  )
                }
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
                  {!compact && <span className="hidden sm:inline">Snooze</span>}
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

            {!t.completed && t.assignedToUserId && t.assignedToUserId !== currentUserId && !compact && (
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

            {!compact && (
              <button
                type="button"
                onClick={() => openSmartTaskModal({ mode: 'edit', editingTask: t })}
                title="Edit / Reassign"
                className="inline-flex size-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 cursor-pointer"
              >
                <Pencil className="size-3.5" />
              </button>
            )}

            {isSuperAdmin && !compact && (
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
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-2 text-xs ml-5">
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
              className="flex-1 min-w-[180px] rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs focus:outline-none"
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

  const heroAccent = isGrowthTheme
    ? 'bg-gradient-to-r from-[#0B2829] via-[#0F3A3C] to-[#134B4E] border-[#1E5C5E]'
    : 'bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] border-[#264785]';

  const activeTabPill = isGrowthTheme
    ? 'bg-[#0F6B54] text-white shadow-xs'
    : 'bg-[#0F1E3D] text-white dark:bg-blue-600 shadow-xs';

  return (
    <div className="space-y-4 pb-20 w-full max-w-full min-w-0">
      {/* Executive Header Banner */}
      <div className={`rounded-2xl border px-4 py-3.5 sm:px-5 text-white shadow-sm flex flex-wrap items-center justify-between gap-3 ${heroAccent}`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">
              Task Command Center
            </h1>
            {isManager && (
              <span className="rounded-full bg-white/15 border border-white/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-100">
                Admin · Full Team Access
              </span>
            )}
          </div>
          <p className="text-xs text-white/80 mt-0.5">
            Clean separation between tasks <strong>tagged to you</strong>, tasks you <strong>allocated</strong>, unassigned items, and <strong>all team tasks</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isManager && kpis.nudgeableCount > 0 && (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkNudgeOverdue()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-3 text-xs font-bold text-slate-950 cursor-pointer disabled:opacity-50"
            >
              <BellRing className="size-3.5" />
              Nudge Overdue ({kpis.nudgeableCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => openSmartTaskModal({ workspace: wsFilter === 'leads_acquisition' ? 'leads_acquisition' : routeWorkspace })}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white text-slate-900 hover:bg-slate-100 px-3.5 text-xs font-bold shadow-xs cursor-pointer transition-colors"
          >
            <Plus className="size-3.5" />
            New Smart Task
          </button>
        </div>
      </div>

      {/* Calm 5-Card KPI Strip (Separates Tagged-to-Me vs Team Clearly) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setActiveTab('my_tasks');
            setStatusChip('pending');
            setIntentFilter(null);
          }}
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 text-left hover:border-blue-400 transition-all cursor-pointer shadow-xs"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-blue-600" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <UserCheck className="size-3 text-blue-600" /> Tagged to Me
          </p>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">{kpis.myPendingCount}</span>
            <span className="text-[10.5px] font-medium text-slate-500">{kpis.myDueToday} today</span>
          </div>
          <p className="mt-1 text-[10px] text-slate-400 tabular-nums">
            {kpis.myPartner} partner · {kpis.myGrowth} growth
          </p>
        </button>

        {isManager ? (
          <button
            type="button"
            onClick={() => {
              setActiveTab('team');
              setStatusChip('pending');
              setAssigneeFilter('ALL');
              setIntentFilter(null);
            }}
            className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 text-left hover:border-indigo-400 transition-all cursor-pointer shadow-xs"
          >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600" />
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Users className="size-3 text-indigo-600" /> Team Open
            </p>
            <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
              <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">{kpis.teamPendingCount}</span>
              <span className="text-[10.5px] font-medium text-slate-500">all reps</span>
            </div>
            <p className="mt-1 text-[10px] text-slate-400 tabular-nums">
              {kpis.unassignedPending} unassigned
            </p>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setActiveTab('my_tasks');
              setStatusChip('today');
              setIntentFilter(null);
            }}
            className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 text-left hover:border-amber-400 transition-all cursor-pointer shadow-xs"
          >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-amber-500" />
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Due Today
            </p>
            <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
              <span className="text-2xl font-bold text-amber-600 leading-none">{kpis.myDueToday}</span>
              <span className="text-[10.5px] font-medium text-slate-500">IST</span>
            </div>
            <p className="mt-1 text-[10px] text-slate-400">Focus today queue</p>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setActiveTab(isManager ? 'team' : 'my_tasks');
            setStatusChip('overdue');
            setAssigneeFilter('ALL');
            setIntentFilter(null);
          }}
          className={`relative overflow-hidden rounded-xl border p-3 text-left transition-all cursor-pointer shadow-xs ${
            (isManager ? kpis.teamOverdueCount : kpis.myOverdue) > 0
              ? 'border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#0E1525] hover:border-rose-400'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525]'
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-rose-600" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <AlertTriangle className="size-3 text-rose-600" /> Overdue
          </p>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-bold text-rose-700 dark:text-rose-400 leading-none">
              {isManager ? kpis.teamOverdueCount : kpis.myOverdue}
            </span>
            <span className="text-[10.5px] font-medium text-rose-600 truncate">
              {kpis.overdueExposure > 0 ? `${formatLakhs(kpis.overdueExposure)}` : 'SLA alert'}
            </span>
          </div>
          <p className="mt-1 text-[10px] text-slate-400">
            {isManager ? `${kpis.myOverdue} tagged to me` : 'Action needed'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('allocated');
            setStatusChip('pending');
            setIntentFilter(null);
          }}
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 text-left hover:border-violet-400 transition-all cursor-pointer shadow-xs"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-violet-600" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Allocated by Me
          </p>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">{kpis.allocatedPending}</span>
            <span className="text-[10.5px] font-medium text-slate-500">open</span>
          </div>
          <p className="mt-1 text-[10px] text-slate-400 tabular-nums">{kpis.allocatedDone} closed</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab(isManager ? 'team' : 'my_tasks');
            setStatusChip('completed_today');
            setAssigneeFilter('ALL');
            setIntentFilter(null);
          }}
          className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 text-left hover:border-emerald-400 transition-all cursor-pointer shadow-xs col-span-2 lg:col-span-1"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Done Today (IST)
          </p>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 leading-none">{kpis.completedToday}</span>
            <span className="text-[10.5px] font-medium text-slate-500">verified</span>
          </div>
          <p className="mt-1 text-[10px] text-slate-400">Click to review closed</p>
        </button>
      </div>

      {/* Duplicate Callback Auto-Merge Banner */}
      {totalDuplicatesCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-[#FEF3C7] dark:bg-amber-950/40 px-4 py-2 text-xs text-[#78350F] dark:text-amber-200 shadow-xs">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Sparkles className="size-3.5 text-amber-600 shrink-0" />
            Detected <strong>{totalDuplicatesCount}</strong> duplicate open callback task(s) across {duplicateGroups.length} account(s). Keep newest &amp; cleanly close older ones?
          </span>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={() => void handleMergeDuplicates()}
            className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1 text-[11px] font-bold text-white cursor-pointer disabled:opacity-50"
          >
            Merge Duplicates ({totalDuplicatesCount})
          </button>
        </div>
      )}

      {/* Primary Tabs (Strict Separation!) + Rapid Quick-Add + View Switcher */}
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
                ? activeTabPill
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <UserCheck className="size-3.5" />
            My Tasks
            <span className="rounded-full bg-white/20 px-1.5 py-0 text-[10px] font-bold tabular-nums">
              {kpis.myPendingCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('allocated');
              setAssigneeFilter('ALL');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              activeTab === 'allocated'
                ? activeTabPill
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Send className="size-3.5" />
            Allocated ({kpis.allocatedPending})
          </button>

          {(isManager || kpis.unassignedPending > 0) && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('unassigned');
                setAssigneeFilter('ALL');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                activeTab === 'unassigned'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
              }`}
            >
              <UserPlus className="size-3.5" />
              Unassigned ({kpis.unassignedPending})
            </button>
          )}

          {isManager && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('team');
                setAssigneeFilter('ALL');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                activeTab === 'team'
                  ? activeTabPill
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="size-3.5" />
              All Team ({kpis.teamPendingCount})
            </button>
          )}
        </div>

        {/* 4 View Modes */}
        <div
          role="group"
          aria-label="Task layout view"
          className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-semibold"
        >
          {(
            [
              { id: 'timeline', label: 'Timeline', Icon: Layers },
              { id: 'board', label: 'Board', Icon: Kanban },
              { id: 'partner', label: 'By Account', Icon: Building2 },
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
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Rapid Quick-Add Bar (1-Line Capture) */}
      <form
        onSubmit={(e) => void handleQuickAdd(e)}
        className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 px-3 py-2 text-xs"
      >
        <Plus className="size-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder="Quick add a task (e.g. Call CA for GST audit, Review rate card) and press Enter…"
          className="flex-1 min-w-[200px] bg-transparent text-xs text-foreground placeholder:text-slate-400 focus:outline-none"
        />
        {isManager && teamMembers.length > 0 && (
          <select
            aria-label="Quick add assignee"
            value={quickAssigneeId}
            onChange={(e) => setQuickAssigneeId(e.target.value)}
            className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-semibold cursor-pointer"
          >
            <option value="SELF">Assign to: Me</option>
            {teamMembers
              .filter((m) => m.userId !== currentUserId)
              .map((m) => (
                <option key={m.userId} value={m.userId}>
                  Assign to: {formatOwnerShortName(m.displayName)}
                </option>
              ))}
          </select>
        )}
        <button
          type="submit"
          disabled={!quickTitle.trim() || quickBusy}
          className="h-7 rounded-md bg-slate-900 dark:bg-blue-600 hover:bg-slate-700 px-3 text-[11px] font-bold text-white cursor-pointer disabled:opacity-40"
        >
          {quickBusy ? 'Adding…' : 'Add (+1h)'}
        </button>
      </form>

      {/* Team Scorecard Strip (All Team tab with completion bars) */}
      {activeTab === 'team' && isManager && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAssigneeFilter('ALL')}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
              assigneeFilter === 'ALL'
                ? 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] text-foreground'
            }`}
          >
            Everyone ({kpis.teamPendingCount})
          </button>
          {execScorecard.map((ex) => {
            const totalToday = ex.doneToday + ex.pending;
            const pct = totalToday > 0 ? Math.round((ex.doneToday / totalToday) * 100) : 0;
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => setAssigneeFilter(assigneeFilter === ex.id ? 'ALL' : ex.id)}
                className={`min-w-[132px] rounded-xl border px-3 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                  assigneeFilter === ex.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-slate-900 dark:text-white truncate">{ex.name}</p>
                  {ex.isMe && (
                    <span className="rounded bg-blue-100 dark:bg-blue-900 px-1 text-[9px] font-bold text-blue-700 dark:text-blue-200">
                      Me
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {ex.pending} open
                  {ex.overdue > 0 ? <span className="text-rose-600 font-bold"> · {ex.overdue} late</span> : null}
                  <span className="text-emerald-600"> · {ex.doneToday} done</span>
                </p>
                <div className="mt-1 h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Filter & Intent Triage Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 space-y-2 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                { id: 'pending', label: 'Open' },
                { id: 'overdue', label: 'Overdue' },
                { id: 'today', label: 'Due Today' },
                { id: 'upcoming', label: 'Upcoming' },
                { id: 'completed_today', label: 'Done Today' },
                { id: 'completed', label: 'All Done' },
              ] as { id: StatusChip; label: string }[]
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusChip(chip.id)}
                className={`rounded-md border px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
                  statusChip === chip.id
                    ? activeTabPill + ' border-transparent'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Workspace Filter Pill */}
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0.5 text-[10.5px] font-semibold">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'partner_crm', label: 'Partner' },
                  { id: 'leads_acquisition', label: 'Growth' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setWsFilter(opt.id)}
                  className={`rounded px-2 py-0.5 cursor-pointer ${
                    wsFilter === opt.id
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search task, firm, owner..."
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-7 text-xs focus:border-blue-500 focus:outline-none w-48"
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

      {/* Main Content Body */}
      {visibleTasks.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-12 text-center space-y-1.5 shadow-xs">
          <CheckCircle2 className="size-8 text-emerald-500 mx-auto" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {activeTab === 'my_tasks'
              ? 'No tasks currently tagged to you here'
              : activeTab === 'unassigned'
                ? 'Zero unassigned orphan tasks'
                : 'No tasks match this filter'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {activeTab === 'my_tasks' && isManager && kpis.teamPendingCount > 0
              ? `Your team still has ${kpis.teamPendingCount} open task(s) — check the "All Team" tab.`
              : 'Use the Quick Add bar above or click "New Smart Task".'}
          </p>
        </div>
      ) : viewMode === 'timeline' ? (
        <div className="space-y-3.5">
          {timelineGroups.sections.map((group) => (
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
      ) : viewMode === 'board' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 items-start">
          {[
            { id: 'overdue', title: 'Overdue', tone: 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800/60', items: timelineGroups.overdue },
            { id: 'today', title: 'Due Today', tone: 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800/60', items: timelineGroups.today },
            { id: 'upcoming', title: 'Upcoming', tone: 'bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-200 border-[#C7D9F2] dark:border-slate-700', items: timelineGroups.upcoming },
          ].map((col) => (
            <div key={col.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
              <div className={`flex items-center justify-between px-3.5 py-2 border-b text-[11px] font-bold uppercase tracking-wider ${col.tone}`}>
                <span>{col.title}</span>
                <span className="rounded-full bg-white/70 dark:bg-slate-900/60 px-2 py-0.5 text-[10px] tabular-nums">
                  {col.items.length}
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {col.items.length === 0 ? (
                  <p className="p-4 text-center text-[11px] text-slate-400">Clear!</p>
                ) : (
                  col.items.map((t) => renderTaskRow(t, { compact: true }))
                )}
              </div>
            </div>
          ))}
        </div>
      ) : viewMode === 'partner' ? (
        <div className="space-y-3.5">
          {partnerGroups.map((pg) => {
            const dueBal = Math.max(0, Number(pg.customer?.outstandingBalance) || 0);
            const openCount = pg.items.filter((i) => !i.completed).length;
            const pgPhone = pg.customer?.contact || pg.customer?.phone || pg.lead?.phoneNormalized || '';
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
                    <div className="min-w-0 flex flex-wrap items-center gap-2">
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
                  {(pg.customer || pg.lead) && pg.items[0] && (
                    <button
                      type="button"
                      onClick={() => openQuickCallbackForTask(pg.items[0], pgPhone)}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <Phone className="size-3" />
                      Handle in 1 Call
                    </button>
                  )}
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pg.items.map((t) => renderTaskRow(t, { hidePartnerPrefix: true }))}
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

      {/* Legacy Escalation Bridge (Only shown if pre-Phase-17 open rows still exist in public.acquisition_tasks) */}
      {openLegacyTasks.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLegacyBridge((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
          >
            <span>
              Legacy Acquisition Escalations ({openLegacyTasks.length} open from earlier table)
            </span>
            <span className="text-[11px] text-blue-600 dark:text-blue-400">
              {showLegacyBridge ? 'Hide' : 'Review & Close →'}
            </span>
          </button>
          {showLegacyBridge && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
              {openLegacyTasks.map((lt) => (
                <div key={lt.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-foreground truncate">{lt.title}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      To: <strong>{lt.assignedTo}</strong> · By: {lt.createdBy}
                      {lt.entityName ? ` · ${lt.entityName}` : ''} · Due {formatCallbackIst(lt.dueAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await updateAcquisitionTaskStatus({
                        taskId: lt.id,
                        status: 'Completed',
                        assigneeResponse: `Closed from Task Command Center by ${currentUserName}`,
                      });
                      addToast('Legacy escalation marked Completed.', 'success');
                    }}
                    className="rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Mark Done
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Right-Side Compact Task Detail Drawer */}
      {detailTask && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[130] flex justify-end">
          <div className="fixed inset-0 bg-slate-950/30 backdrop-blur-[1px]" onClick={() => setDetailTaskId(null)} />
          <aside className="relative z-10 h-full w-full max-w-[400px] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 p-4">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {detailTask.category} · {detailTask.priority}
                </p>
                <h2 className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white leading-snug">
                  {parseTaskPresentation(detailTask).headline}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailTaskId(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {detailTask.task && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3 text-slate-700 dark:text-slate-200 whitespace-pre-line">
                  {detailTask.task}
                </div>
              )}
              <dl className="grid grid-cols-2 gap-2.5 text-[11px]">
                <div className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                  <dt className="text-slate-400 uppercase font-bold text-[9.5px]">Assignee</dt>
                  <dd className="mt-0.5 font-semibold text-foreground">{detailTask.assignedToName || 'Unassigned'}</dd>
                </div>
                <div className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                  <dt className="text-slate-400 uppercase font-bold text-[9.5px]">Created By</dt>
                  <dd className="mt-0.5 font-semibold text-foreground">{detailTask.createdByName || 'System / Legacy'}</dd>
                </div>
                <div className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                  <dt className="text-slate-400 uppercase font-bold text-[9.5px]">Due (IST)</dt>
                  <dd className="mt-0.5 font-semibold text-foreground tabular-nums">{formatCallbackIst(detailTask.dueDate)}</dd>
                </div>
                <div className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                  <dt className="text-slate-400 uppercase font-bold text-[9.5px]">Alarm Status</dt>
                  <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                    {detailTask.reminderNotifiedAt ? `Fired ${formatCallbackIst(detailTask.reminderNotifiedAt)}` : 'Armed / Pending'}
                  </dd>
                </div>
              </dl>
              {detailTask.completionNote && (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-2.5 text-emerald-800 dark:text-emerald-200">
                  <strong>Closing Note:</strong> {detailTask.completionNote}
                </div>
              )}
            </div>
            <div className="border-t border-slate-200 dark:border-slate-800 p-3 flex flex-wrap gap-2">
              {(detailTask.customerId || detailTask.leadId) && (
                <button
                  type="button"
                  onClick={() => {
                    const t = detailTask;
                    setDetailTaskId(null);
                    openQuickCallbackForTask(t);
                  }}
                  className="flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  Handle Call
                </button>
              )}
              {(detailTask.customerId || detailTask.leadId) && (
                <button
                  type="button"
                  onClick={() => {
                    const t = detailTask;
                    setDetailTaskId(null);
                    navigate(t.customerId ? `/call-mode?customerId=${t.customerId}` : `/leads/call-mode?leadId=${t.leadId}`);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-foreground hover:bg-slate-50 cursor-pointer"
                >
                  Full Page
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const t = detailTask;
                  setDetailTaskId(null);
                  openSmartTaskModal({ mode: 'edit', editingTask: t });
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-foreground hover:bg-slate-50 cursor-pointer"
              >
                Edit
              </button>
            </div>
          </aside>
        </div>,
        document.body,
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
