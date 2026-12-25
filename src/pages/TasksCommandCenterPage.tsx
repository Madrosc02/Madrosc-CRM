import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useNotifications } from '../components/notifications/GlobalNotificationCenter';
import {
  completeSmartTask,
  deleteSmartTask,
  reopenSmartTask,
  sendTaskNudgeNotification,
} from '../services/smartTasksApi';
import type { SmartTask, SmartTaskPriority } from '../types/notifications';

type PrimaryTab = 'my_tasks' | 'allocated' | 'team';
type StatusChip = 'pending' | 'overdue' | 'today' | 'upcoming' | 'completed';

const PRIORITY_STYLES: Record<SmartTaskPriority, string> = {
  Urgent: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
  High: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  Medium: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
  Low: 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function formatDueCountdown(iso: string, completed: boolean): { label: string; tone: 'red' | 'amber' | 'slate' | 'emerald' } {
  if (completed) {
    return { label: 'Completed', tone: 'emerald' };
  }
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return { label: '—', tone: 'slate' };
  const diffMins = Math.round((ts - Date.now()) / 60_000);
  if (diffMins < 0) {
    const abs = Math.abs(diffMins);
    const label = abs >= 1440 ? `Overdue by ${Math.floor(abs / 1440)}d` : abs >= 60 ? `Overdue by ${Math.floor(abs / 60)}h` : `Overdue by ${abs}m`;
    return { label, tone: 'red' };
  }
  if (diffMins <= 60) {
    return { label: diffMins <= 1 ? 'Due now' : `Due in ${diffMins}m`, tone: 'amber' };
  }
  if (diffMins < 1440) {
    return { label: `Due in ${Math.floor(diffMins / 60)}h`, tone: 'amber' };
  }
  return {
    label: new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
    tone: 'slate',
  };
}

function isSameLocalDay(iso: string | null | undefined, ref = new Date()): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

export const TasksCommandCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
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
  const [allocatedView, setAllocatedView] = useState<'pending' | 'completed'>('pending');
  const [priorityFilter, setPriorityFilter] = useState<'All' | SmartTaskPriority>('All');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [closingNote, setClosingNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const isMyTask = (t: SmartTask) =>
    currentUserId && t.assignedToUserId
      ? t.assignedToUserId === currentUserId
      : !t.assignedToUserId; // legacy rows without assignee appear cleanly in My Tasks

  const isAllocatedByMe = (t: SmartTask) =>
    Boolean(
      currentUserId &&
        t.createdByUserId === currentUserId &&
        t.assignedToUserId &&
        t.assignedToUserId !== currentUserId,
    );

  const kpis = useMemo(() => {
    const nowMs = Date.now();
    const myPending = smartTasks.filter((t) => isMyTask(t) && !t.completed).length;
    const overdueCritical = smartTasks.filter((t) => {
      if (t.completed) return false;
      if (!isManager && !isMyTask(t)) return false;
      return new Date(t.dueDate).getTime() < nowMs;
    }).length;
    const allocatedPending = smartTasks.filter((t) => isAllocatedByMe(t) && !t.completed).length;
    const completedToday = smartTasks.filter((t) => {
      if (!t.completed) return false;
      if (!isManager && !isMyTask(t) && !isAllocatedByMe(t)) return false;
      return isSameLocalDay(t.completedAt || t.dueDate);
    }).length;

    return { myPending, overdueCritical, allocatedPending, completedToday };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartTasks, currentUserId, isManager]);

  const myTasksCount = useMemo(
    () => smartTasks.filter((t) => isMyTask(t) && !t.completed).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [smartTasks, currentUserId],
  );

  const allocatedCounts = useMemo(() => {
    const mine = smartTasks.filter(isAllocatedByMe);
    return {
      pending: mine.filter((t) => !t.completed).length,
      completed: mine.filter((t) => t.completed).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartTasks, currentUserId]);

  const execScorecard = useMemo(() => {
    const nowMs = Date.now();
    const map = new Map<string, { name: string; pending: number; overdue: number; doneToday: number }>();
    for (const m of teamMembers) {
      map.set(m.userId, { name: m.displayName, pending: 0, overdue: 0, doneToday: 0 });
    }
    for (const t of smartTasks) {
      const key = t.assignedToUserId || 'unassigned';
      if (!map.has(key)) {
        map.set(key, { name: t.assignedToName || 'Unassigned', pending: 0, overdue: 0, doneToday: 0 });
      }
      const entry = map.get(key)!;
      if (t.completed) {
        if (isSameLocalDay(t.completedAt || t.dueDate)) entry.doneToday += 1;
      } else {
        entry.pending += 1;
        if (new Date(t.dueDate).getTime() < nowMs) entry.overdue += 1;
      }
    }
    return Array.from(map.entries()).map(([id, data]) => ({ id, ...data }));
  }, [teamMembers, smartTasks]);

  const visibleTasks = useMemo(() => {
    const nowMs = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endTodayMs = endOfToday.getTime();
    const q = search.trim().toLowerCase();

    return smartTasks
      .filter((t) => {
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
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
        return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartTasks, activeTab, myChip, allocatedView, assigneeFilter, priorityFilter, search, currentUserId]);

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
      await refreshSmartTasks();
      addToast('Task marked completed!', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to complete task.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReopen = async (task: SmartTask) => {
    setBusyId(task.id);
    try {
      await reopenSmartTask(task.id);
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
        sent
          ? `Live nudge sent to ${task.assignedToName || 'executive'}!`
          : 'Reminder timestamp logged.',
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
    if (!window.confirm(`Delete task "${task.title || task.task}"?`)) return;
    setBusyId(task.id);
    try {
      await deleteSmartTask(task.id);
      await refreshSmartTasks();
      addToast('Task deleted.', 'success');
    } catch {
      addToast('Failed to delete task.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openEntityInCallMode = (t: SmartTask) => {
    if (t.customerId) navigate(`/call-mode?customerId=${t.customerId}`);
    else if (t.leadId) navigate(`/leads/call-mode?leadId=${t.leadId}`);
  };

  return (
    <div className="space-y-4 pb-16">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Task Command Center
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Unified task delegation, real-time alerts &amp; executive accountability across Partner CRM and Growth
          </p>
        </div>

        <button
          type="button"
          onClick={() => openSmartTaskModal()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-bold text-white shadow-sm cursor-pointer"
        >
          <Plus className="size-4" />
          New Task
        </button>
      </div>

      {/* 4 Click-to-Filter KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab('my_tasks');
            setMyChip('pending');
          }}
          className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 text-left hover:border-blue-400 transition-colors cursor-pointer shadow-xs"
        >
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            My Pending
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-foreground tabular-nums">
            {kpis.myPending}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('my_tasks');
            setMyChip('overdue');
          }}
          className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer shadow-xs ${
            kpis.overdueCritical > 0
              ? 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/30'
              : 'border-slate-200 dark:border-border bg-white dark:bg-card'
          }`}
        >
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground flex items-center gap-1">
            {kpis.overdueCritical > 0 && <AlertTriangle className="size-3 text-rose-600" />}
            Overdue Critical
          </p>
          <p
            className={`mt-1 text-2xl font-extrabold tabular-nums ${
              kpis.overdueCritical > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-900 dark:text-foreground'
            }`}
          >
            {kpis.overdueCritical}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('allocated');
            setAllocatedView('pending');
          }}
          className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 text-left hover:border-indigo-400 transition-colors cursor-pointer shadow-xs"
        >
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            Allocated by Me (Pending)
          </p>
          <p className="mt-1 text-2xl font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
            {kpis.allocatedPending}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('my_tasks');
            setMyChip('completed');
          }}
          className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/25 p-3.5 text-left hover:border-emerald-400 transition-colors cursor-pointer shadow-xs"
        >
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            Completed Today
          </p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
            {kpis.completedToday}
          </p>
        </button>
      </div>

      {/* 3 Primary Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-border pb-2">
        <button
          type="button"
          onClick={() => {
            setActiveTab('my_tasks');
            setAssigneeFilter('ALL');
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors ${
            activeTab === 'my_tasks'
              ? 'bg-[#162338] text-white dark:bg-indigo-600 shadow-xs'
              : 'text-slate-600 dark:text-muted-foreground hover:bg-slate-100 dark:hover:bg-muted'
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
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors ${
            activeTab === 'allocated'
              ? 'bg-[#162338] text-white dark:bg-indigo-600 shadow-xs'
              : 'text-slate-600 dark:text-muted-foreground hover:bg-slate-100 dark:hover:bg-muted'
          }`}
        >
          <Send className="size-3.5" />
          Allocated by Me ({allocatedCounts.pending} Pending · {allocatedCounts.completed} Done)
        </button>

        {isManager && (
          <button
            type="button"
            onClick={() => {
              setActiveTab('team');
              setAssigneeFilter('ALL');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'team'
                ? 'bg-[#162338] text-white dark:bg-indigo-600 shadow-xs'
                : 'text-slate-600 dark:text-muted-foreground hover:bg-slate-100 dark:hover:bg-muted'
            }`}
          >
            <Users className="size-3.5" />
            All Team Tasks
          </button>
        )}
      </div>

      {/* Team Scorecard Strip (All Team Tasks tab) */}
      {activeTab === 'team' && isManager && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAssigneeFilter('ALL')}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
              assigneeFilter === 'ALL'
                ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200'
                : 'border-slate-200 dark:border-border bg-white dark:bg-card text-foreground'
            }`}
          >
            All Team
          </button>
          {execScorecard.map((ex) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => setAssigneeFilter(assigneeFilter === ex.id ? 'ALL' : ex.id)}
              className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                assigneeFilter === ex.id
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40'
                  : 'border-slate-200 dark:border-border bg-white dark:bg-card hover:bg-slate-50'
              }`}
            >
              <p className="font-bold text-foreground">{ex.name}</p>
              <p className="mt-0.5 text-[10.5px] text-muted-foreground tabular-nums">
                {ex.pending} pending
                {ex.overdue > 0 ? <span className="text-rose-600 font-bold"> · {ex.overdue} overdue</span> : null}
                <span className="text-emerald-600"> · {ex.doneToday} done today</span>
              </p>
            </button>
          ))}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {activeTab === 'my_tasks' && (
            <>
              {(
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
                  className={`rounded-full border px-2.5 py-1 font-semibold cursor-pointer ${
                    myChip === chip.id
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/40 text-slate-600 dark:text-muted-foreground'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </>
          )}

          {activeTab === 'allocated' && (
            <>
              <button
                type="button"
                onClick={() => setAllocatedView('pending')}
                className={`rounded-full border px-2.5 py-1 font-semibold cursor-pointer ${
                  allocatedView === 'pending'
                    ? 'border-amber-500 bg-amber-500 text-white'
                    : 'border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/40 text-slate-600 dark:text-muted-foreground'
                }`}
              >
                Pending / In Progress ({allocatedCounts.pending})
              </button>
              <button
                type="button"
                onClick={() => setAllocatedView('completed')}
                className={`rounded-full border px-2.5 py-1 font-semibold cursor-pointer ${
                  allocatedView === 'completed'
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/40 text-slate-600 dark:text-muted-foreground'
                }`}
              >
                Done / Completed ({allocatedCounts.completed})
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
              placeholder="Search task, firm, or person..."
              className="rounded-lg border border-slate-200 dark:border-input bg-slate-50 dark:bg-background pl-8 pr-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none w-52"
            />
          </div>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'All' | SmartTaskPriority)}
            className="rounded-lg border border-slate-200 dark:border-input bg-white dark:bg-background px-2.5 py-1.5 text-xs font-medium"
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
              className="rounded-lg border border-slate-200 dark:border-input bg-white dark:bg-background px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="ALL">All Assignees</option>
              {teamMembers.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Task List Box */}
      <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-sm overflow-hidden divide-y divide-slate-100 dark:divide-border">
        {visibleTasks.length === 0 ? (
          <div className="p-12 text-center space-y-1.5">
            <CheckCircle2 className="size-8 text-emerald-500 mx-auto" />
            <p className="text-sm font-semibold text-foreground">No tasks match this view</p>
            <p className="text-xs text-muted-foreground">
              Click &ldquo;+ New Task&rdquo; to schedule a follow-up or delegate to your team.
            </p>
          </div>
        ) : (
          visibleTasks.map((t) => {
            const countdown = formatDueCountdown(t.dueDate, t.completed);
            const isCompleting = completingTaskId === t.id;
            const hasLinkedEntity = Boolean(t.customerId || t.leadId);
            const isBusy = busyId === t.id;

            return (
              <div key={t.id} className="px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-muted/20 transition-colors space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-bold ${t.completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-foreground'}`}>
                        {t.title || t.task}
                      </span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${PRIORITY_STYLES[t.priority]}`}>
                        {t.priority}
                      </span>
                      <span className="rounded-md bg-slate-100 dark:bg-muted px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-muted-foreground">
                        {t.category}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                          countdown.tone === 'red'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                            : countdown.tone === 'amber'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : countdown.tone === 'emerald'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-muted dark:text-muted-foreground'
                        }`}
                      >
                        {countdown.label}
                      </span>
                    </div>

                    {t.title && t.task && t.task !== t.title && (
                      <p className="text-xs text-slate-600 dark:text-muted-foreground leading-relaxed">
                        {t.task}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-muted-foreground">
                      {t.entityName && (
                        <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                          {t.leadId ? 'Lead: ' : 'Client: '}
                          {t.entityName}
                        </span>
                      )}
                      {t.assignedToName && (
                        <span>
                          Assigned to: <strong className="text-foreground">{t.assignedToName}</strong>
                        </span>
                      )}
                      {t.createdByName && (
                        <span>By: {t.createdByName}</span>
                      )}
                      <span className="font-mono">
                        Due: {new Date(t.dueDate).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}
                      </span>
                    </div>

                    {t.completed && (t.completionNote || t.completedAt) && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                        Done{t.completedAt ? ` · ${new Date(t.completedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}` : ''}
                        {t.completionNote ? ` — "${t.completionNote}"` : ''}
                      </p>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {hasLinkedEntity && (
                      <button
                        type="button"
                        onClick={() => openEntityInCallMode(t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-foreground hover:bg-slate-50 cursor-pointer"
                      >
                        <ExternalLink className="size-3" />
                        Call Mode
                      </button>
                    )}

                    {!t.completed && activeTab === 'allocated' && t.assignedToUserId && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleNudge(t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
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
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                      >
                        <CheckCircle2 className="size-3" />
                        Mark Done
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReopen(t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-border px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-muted-foreground hover:bg-slate-50 cursor-pointer"
                      >
                        <RotateCcw className="size-3" />
                        Reopen
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openSmartTaskModal({ mode: 'edit', editingTask: t })}
                      title="Edit / Reassign"
                      className="rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background p-1.5 text-slate-500 hover:text-foreground hover:bg-slate-50 cursor-pointer"
                    >
                      <Pencil className="size-3.5" />
                    </button>

                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(t)}
                        title="Delete task"
                        className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Lightweight Inline Closing-Note Popover */}
                {isCompleting && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-2.5 text-xs">
                    <input
                      type="text"
                      value={closingNote}
                      onChange={(e) => setClosingNote(e.target.value)}
                      placeholder="Optional closing note (e.g., UTR received, price list sent)..."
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
          })
        )}
      </div>
    </div>
  );
};

export default TasksCommandCenterPage;
