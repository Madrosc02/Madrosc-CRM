import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  CheckCheck,
  Clock,
  Phone,
  PhoneCall,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import {
  fetchActiveTeamMembersForTasks,
  fetchAllSmartTasks,
  fetchMyCrmNotifications,
  mapCrmNotification,
  markAllNotificationsReadInDb,
  markNotificationReadInDb,
  updateSmartTask,
} from '../../services/smartTasksApi';
import { isAutoSlaFollowup } from '../../lib/leadQueueRules';
import type {
  CrmNotification,
  SmartTask,
  SmartTaskModalPrefill,
  SmartTaskPriority,
  TeamMember,
} from '../../types/notifications';
import { SmartTaskModal } from '../tasks/SmartTaskModal';

interface ScheduledCallAlert {
  alertKey: string;
  entityType: 'lead' | 'customer' | 'task';
  entityId: string;
  name: string;
  phone: string;
  subtitle: string;
  scheduledAtIso: string;
  stage: 'soon' | 'due';
  actionUrl: string;
  taskId?: string;
}

interface NotificationContextValue {
  smartTasks: SmartTask[];
  teamMembers: TeamMember[];
  notifications: CrmNotification[];
  unreadCount: number;
  myPendingBadgeCount: number;
  soundEnabled: boolean;
  toggleSound: () => void;
  desktopPermission: NotificationPermission | 'unsupported';
  requestDesktopPermission: () => Promise<void>;
  refreshSmartTasks: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  openSmartTaskModal: (prefill?: SmartTaskModalPrefill) => void;
  closeSmartTaskModal: () => void;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

const SOUND_KEY = 'madrosc_notif_sound_enabled';
const ALARM_STORAGE_KEY = 'madrosc_fired_call_alarms_v1';

function readFiredAlarms(): Set<string> {
  try {
    const raw = sessionStorage.getItem(ALARM_STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

function saveFiredAlarms(set: Set<string>) {
  try {
    const arr = Array.from(set).slice(-200);
    sessionStorage.setItem(ALARM_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
}

function playGentleChime(urgent = false) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 880 : 660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(urgent ? 1046 : 784, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore autoplay restrictions silently
  }
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffMins = Math.floor((Date.now() - ts) / 60_000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const hrs = Math.floor(diffMins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

const PRIORITY_ACCENT: Record<SmartTaskPriority, string> = {
  Urgent: 'border-l-rose-600',
  High: 'border-l-amber-500',
  Medium: 'border-l-blue-600',
  Low: 'border-l-slate-400',
};

export const GlobalNotificationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const navigate = useNavigate();
  const { user, userDisplayName } = useAuth();
  const { customers } = useApp();
  const { leads, rescheduleLeadFollowup } = useLeads();
  const { addToast } = useToast();

  const userId = user?.id || null;
  const userName = (userDisplayName || user?.email?.split('@')[0] || '').trim().toLowerCase();

  const [smartTasks, setSmartTasks] = useState<SmartTask[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [notifications, setNotifications] = useState<CrmNotification[]>([]);
  const [livePushes, setLivePushes] = useState<CrmNotification[]>([]);
  const [callAlerts, setCallAlerts] = useState<ScheduledCallAlert[]>([]);
  const [modalPrefill, setModalPrefill] = useState<SmartTaskModalPrefill | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [desktopPermission, setDesktopPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );

  const firedAlarmsRef = useRef<Set<string>>(readFiredAlarms());
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const refreshSmartTasks = useCallback(async () => {
    if (!userId) return;
    try {
      const list = await fetchAllSmartTasks();
      setSmartTasks(list);
    } catch {
      // Non-blocking
    }
  }, [userId]);

  const refreshNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      const list = await fetchMyCrmNotifications(userId);
      setNotifications(list);
      list.forEach((n) => seenNotifIdsRef.current.add(n.id));
    } catch {
      // Non-blocking
    }
  }, [userId]);

  // Initial load of tasks, team directory & notifications
  useEffect(() => {
    if (!userId) {
      setSmartTasks([]);
      setNotifications([]);
      setTeamMembers([]);
      return;
    }
    void refreshSmartTasks();
    void refreshNotifications();
    void fetchActiveTeamMembersForTasks().then(setTeamMembers);
  }, [userId, refreshSmartTasks, refreshNotifications]);

  // Trigger desktop + sound + live card alert on new incoming notification
  const triggerIncomingAlert = useCallback((notif: CrmNotification) => {
    if (seenNotifIdsRef.current.has(notif.id)) return;
    seenNotifIdsRef.current.add(notif.id);
    setNotifications((prev) => [notif, ...prev.filter((x) => x.id !== notif.id)].slice(0, 50));
    setLivePushes((prev) => [notif, ...prev].slice(0, 3));

    if (soundEnabledRef.current) {
      playGentleChime(notif.priority === 'Urgent');
    }

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(notif.title, {
          body: notif.message || 'Open Madrosc CRM to view details.',
          tag: `crm-${notif.id}`,
        });
        n.onclick = () => {
          window.focus();
          if (notif.actionUrl) navigate(notif.actionUrl);
          n.close();
        };
      } catch {
        // Ignore browser restriction
      }
    }

    // Refresh tasks list immediately when a task notification lands
    if (notif.type === 'task_assigned' || notif.type === 'task_completed') {
      void refreshSmartTasks();
    }
  }, [navigate, refreshSmartTasks]);

  // Supabase Realtime push subscription + 45s fallback poll
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return undefined;

    const channel = supabase
      .channel(`crm-notifications-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'crm_notifications',
          filter: `recipient_user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload?.new) {
            triggerIncomingAlert(mapCrmNotification(payload.new));
          }
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tasks',
        },
        () => {
          void refreshSmartTasks();
        },
      )
      .subscribe();

    const pollTimer = window.setInterval(async () => {
      try {
        const fresh = await fetchMyCrmNotifications(userId);
        for (const item of fresh) {
          if (!item.isRead && !seenNotifIdsRef.current.has(item.id)) {
            triggerIncomingAlert(item);
          }
        }
        setNotifications(fresh);
      } catch {
        // Ignore transient network errors
      }
    }, 45_000);

    return () => {
      window.clearInterval(pollTimer);
      void supabase.removeChannel(channel);
    };
  }, [userId, triggerIncomingAlert, refreshSmartTasks]);

  // Exact-time Scheduled Call Alarm Engine (every 30s)
  useEffect(() => {
    if (!userId) return undefined;

    const checkAlarms = () => {
      const nowMs = Date.now();
      const soonWindowMs = 5 * 60_000;
      const staleLimitMs = 20 * 60_000;
      const nextAlerts: ScheduledCallAlert[] = [];

      // 1. Assigned leads with scheduled follow-up timestamps
      for (const lead of leads) {
        if (lead.stage === 'Converted' || lead.stage === 'Lost') continue;
        if (!lead.nextFollowupAt || isAutoSlaFollowup(lead)) continue;
        const owner = (lead.assignedTo || '').trim().toLowerCase();
        if (owner && userName && !owner.includes(userName) && !userName.includes(owner)) continue;

        const targetMs = new Date(lead.nextFollowupAt).getTime();
        if (Number.isNaN(targetMs)) continue;
        const diffMs = targetMs - nowMs;

        let stage: 'soon' | 'due' | null = null;
        if (diffMs <= 0 && diffMs >= -staleLimitMs) stage = 'due';
        else if (diffMs > 0 && diffMs <= soonWindowMs) stage = 'soon';
        if (!stage) continue;

        const alertKey = `lead:${lead.id}:${lead.nextFollowupAt}:${stage}`;
        if (firedAlarmsRef.current.has(alertKey)) continue;
        firedAlarmsRef.current.add(alertKey);
        nextAlerts.push({
          alertKey,
          entityType: 'lead',
          entityId: lead.id,
          name: lead.firmName,
          phone: lead.phoneNormalized || '',
          subtitle: lead.lastCallDisposition || `${lead.district || ''} ${lead.state || ''}`.trim() || 'Scheduled lead callback',
          scheduledAtIso: lead.nextFollowupAt,
          stage,
          actionUrl: `/leads/call-mode?queue=scheduled&leadId=${lead.id}`,
        });
      }

      // 2. Assigned pending tasks reaching exact due time (especially Scheduled Callback)
      for (const t of smartTasks) {
        if (t.completed) continue;
        if (t.assignedToUserId && t.assignedToUserId !== userId) continue;
        const targetMs = new Date(t.dueDate).getTime();
        if (Number.isNaN(targetMs)) continue;
        const diffMs = targetMs - nowMs;

        let stage: 'soon' | 'due' | null = null;
        if (diffMs <= 0 && diffMs >= -staleLimitMs) stage = 'due';
        else if (diffMs > 0 && diffMs <= soonWindowMs) stage = 'soon';
        if (!stage) continue;

        const alertKey = `task:${t.id}:${t.dueDate}:${stage}`;
        if (firedAlarmsRef.current.has(alertKey)) continue;
        firedAlarmsRef.current.add(alertKey);

        const linkedCust = t.customerId ? customers.find((c) => c.id === t.customerId) : undefined;
        const linkedLead = t.leadId ? leads.find((l) => l.id === t.leadId) : undefined;
        const actionUrl = t.customerId
          ? `/call-mode?customerId=${t.customerId}`
          : t.leadId
            ? `/leads/call-mode?leadId=${t.leadId}`
            : `/tasks?taskId=${t.id}`;

        nextAlerts.push({
          alertKey,
          entityType: t.customerId ? 'customer' : t.leadId ? 'lead' : 'task',
          entityId: t.customerId || t.leadId || t.id,
          name: t.entityName || t.title || 'Scheduled Task',
          phone: linkedCust?.contact || linkedCust?.phone || linkedLead?.phoneNormalized || '',
          subtitle: t.title || t.task.slice(0, 80),
          scheduledAtIso: t.dueDate,
          stage,
          actionUrl,
          taskId: t.id,
        });
      }

      if (nextAlerts.length > 0) {
        saveFiredAlarms(firedAlarmsRef.current);
        setCallAlerts((prev) => [...nextAlerts, ...prev].slice(0, 3));
        if (soundEnabledRef.current) playGentleChime(nextAlerts.some((a) => a.stage === 'due'));
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          for (const a of nextAlerts) {
            try {
              const n = new Notification(
                a.stage === 'due' ? `Scheduled call due: ${a.name}` : `Upcoming call (5m): ${a.name}`,
                { body: `${a.phone ? `${a.phone} · ` : ''}${a.subtitle}` },
              );
              n.onclick = () => {
                window.focus();
                navigate(a.actionUrl);
                n.close();
              };
            } catch {
              // Ignore
            }
          }
        }
      }
    };

    checkAlarms();
    const timer = window.setInterval(checkAlarms, 30_000);
    return () => window.clearInterval(timer);
  }, [userId, userName, leads, customers, smartTasks, navigate]);

  const markAsRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setLivePushes((prev) => prev.filter((n) => n.id !== id));
    await markNotificationReadInDb(id);
  }, []);

  const markAllAsRead = useCallback(async () => {
    if (!userId) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setLivePushes([]);
    await markAllNotificationsReadInDb(userId);
  }, [userId]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_KEY, String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const requestDesktopPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setDesktopPermission(perm);
    addToast(
      perm === 'granted' ? 'Desktop alerts enabled!' : 'Desktop alerts blocked by browser.',
      perm === 'granted' ? 'success' : 'info',
    );
  }, [addToast]);

  const handleSnoozeAlert = async (alert: ScheduledCallAlert, minutes: number) => {
    const newIso = new Date(Date.now() + minutes * 60_000).toISOString();
    setCallAlerts((prev) => prev.filter((a) => a.alertKey !== alert.alertKey));
    try {
      if (alert.entityType === 'lead' && !alert.taskId) {
        await rescheduleLeadFollowup(alert.entityId, newIso);
      } else if (alert.taskId) {
        await updateSmartTask(alert.taskId, { dueDateIso: newIso });
        await refreshSmartTasks();
      }
      addToast(`Snoozed ${alert.name} by ${minutes}m.`, 'info');
    } catch {
      addToast('Could not snooze reminder.', 'error');
    }
  };

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  const myPendingBadgeCount = useMemo(() => {
    if (!userId) return 0;
    return smartTasks.filter((t) => {
      if (t.completed) return false;
      if (t.assignedToUserId) return t.assignedToUserId === userId;
      return true;
    }).length;
  }, [smartTasks, userId]);

  const openSmartTaskModal = useCallback((prefill?: SmartTaskModalPrefill) => {
    setModalPrefill(prefill || null);
    setIsModalOpen(true);
  }, []);

  const closeSmartTaskModal = useCallback(() => {
    setIsModalOpen(false);
    setModalPrefill(null);
  }, []);

  const value = useMemo<NotificationContextValue>(
    () => ({
      smartTasks,
      teamMembers,
      notifications,
      unreadCount,
      myPendingBadgeCount,
      soundEnabled,
      toggleSound,
      desktopPermission,
      requestDesktopPermission,
      refreshSmartTasks,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      openSmartTaskModal,
      closeSmartTaskModal,
    }),
    [
      smartTasks,
      teamMembers,
      notifications,
      unreadCount,
      myPendingBadgeCount,
      soundEnabled,
      toggleSound,
      desktopPermission,
      requestDesktopPermission,
      refreshSmartTasks,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      openSmartTaskModal,
      closeSmartTaskModal,
    ],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}

      {/* Global Live On-Screen Alert Stack (z-[100] top-right, never steals focus) */}
      {(livePushes.length > 0 || callAlerts.length > 0) && (
        <div className="fixed right-4 top-16 z-[100] flex w-[360px] max-w-[92vw] flex-col gap-2.5 pointer-events-none">
          {callAlerts.map((alert) => (
            <div
              key={alert.alertKey}
              className={`pointer-events-auto rounded-xl border border-l-4 bg-white dark:bg-slate-900 p-3.5 shadow-2xl text-xs space-y-2 ${
                alert.stage === 'due'
                  ? 'border-emerald-200 border-l-emerald-600 dark:border-emerald-800'
                  : 'border-amber-200 border-l-amber-500 dark:border-amber-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider ${
                      alert.stage === 'due'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    <PhoneCall className="size-2.5" />
                    {alert.stage === 'due' ? 'Scheduled Call Due Now' : 'Upcoming Call (5 min)'}
                  </span>
                  <p className="mt-1 font-bold text-slate-900 dark:text-white text-[13px] truncate">
                    {alert.name}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {alert.phone ? <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{alert.phone} · </span> : null}
                    {alert.subtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCallAlerts((prev) => prev.filter((a) => a.alertKey !== alert.alertKey))}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCallAlerts((prev) => prev.filter((a) => a.alertKey !== alert.alertKey));
                    navigate(alert.actionUrl);
                  }}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  Open in Call Mode →
                </button>
                {alert.phone && (
                  <a
                    href={`tel:${alert.phone}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                  >
                    <Phone className="size-3" /> Call
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void handleSnoozeAlert(alert, 10)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                >
                  +10m
                </button>
                <button
                  type="button"
                  onClick={() => void handleSnoozeAlert(alert, 30)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                >
                  +30m
                </button>
              </div>
            </div>
          ))}

          {livePushes.map((notif) => (
            <div
              key={notif.id}
              className={`pointer-events-auto rounded-xl border border-slate-200 dark:border-slate-700 border-l-4 ${PRIORITY_ACCENT[notif.priority]} bg-white dark:bg-slate-900 p-3.5 shadow-2xl text-xs space-y-2`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white leading-snug">
                    {notif.title}
                  </p>
                  {notif.message && (
                    <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                      {notif.message}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setLivePushes((prev) => prev.filter((x) => x.id !== notif.id))}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {notif.actionUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      void markAsRead(notif.id);
                      navigate(notif.actionUrl!);
                    }}
                    className="rounded-lg bg-indigo-600 hover:bg-indigo-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Open
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void markAsRead(notif.id)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                >
                  Mark read
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Unified Smart Add / Edit Task Modal (Available from ANY screen) */}
      <SmartTaskModal
        isOpen={isModalOpen}
        prefill={modalPrefill}
        teamMembers={teamMembers}
        onClose={closeSmartTaskModal}
        onSaved={() => void refreshSmartTasks()}
      />
    </NotificationContext.Provider>
  );
};

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within GlobalNotificationProvider');
  }
  return ctx;
}

/**
 * Reusable Top-Bar Notification Bell Popover (Single unified Bell for BOTH Partner CRM & Growth).
 */
export const NotificationBellDropdown: React.FC = () => {
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    soundEnabled,
    toggleSound,
    desktopPermission,
    requestDesktopPermission,
    markAsRead,
    markAllAsRead,
  } = useNotifications();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'tasks' | 'calls'>('all');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const filtered = useMemo(() => {
    if (tab === 'tasks') return notifications.filter((n) => n.type !== 'scheduled_call_due');
    if (tab === 'calls') return notifications.filter((n) => n.type === 'scheduled_call_due');
    return notifications;
  }, [notifications, tab]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex items-center justify-center rounded-md border border-border bg-card p-2 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
        title="Notifications & Scheduled Call Alerts"
      >
        <Bell className="size-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex min-w-[16px] h-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9.5px] font-bold text-white tabular-nums shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-[90] mt-2 w-[360px] max-w-[92vw] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-foreground">Notifications</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleSound}
                title={soundEnabled ? 'Mute sound' : 'Unmute sound'}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {soundEnabled ? <Volume2 className="size-3.5 text-emerald-600" /> : <VolumeX className="size-3.5" />}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllAsRead()}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                >
                  <CheckCheck className="size-3" /> Read all
                </button>
              )}
            </div>
          </div>

          {desktopPermission === 'default' && (
            <div className="flex items-center justify-between gap-2 bg-indigo-50/70 dark:bg-indigo-950/35 border-b border-indigo-100 dark:border-indigo-900/50 px-3.5 py-2 text-[11px]">
              <span className="text-indigo-900 dark:text-indigo-200 font-medium">
                Get alerts while using Marg/WhatsApp?
              </span>
              <button
                type="button"
                onClick={() => void requestDesktopPermission()}
                className="rounded bg-indigo-600 px-2 py-0.5 text-[10.5px] font-bold text-white hover:bg-indigo-700 cursor-pointer shrink-0"
              >
                Enable
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 border-b border-slate-100 dark:border-slate-800 px-3 py-1.5 text-[11px]">
            {[
              { id: 'all', label: 'All' },
              { id: 'tasks', label: 'Tasks' },
              { id: 'calls', label: 'Scheduled Calls' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as 'all' | 'tasks' | 'calls')}
                className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                  tab === t.id
                    ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground flex flex-col items-center gap-1.5">
                <BellOff className="size-5 text-slate-300" />
                No notifications yet
              </div>
            ) : (
              filtered.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    void markAsRead(n.id);
                    setOpen(false);
                    if (n.actionUrl) navigate(n.actionUrl);
                  }}
                  className={`w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer ${
                    !n.isRead ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className={`text-xs leading-snug ${!n.isRead ? 'font-bold text-slate-900 dark:text-white' : 'font-medium text-slate-700 dark:text-slate-300'}`}>
                      {n.title}
                    </p>
                    {!n.isRead && <span className="mt-1 size-1.5 shrink-0 rounded-full bg-indigo-600" />}
                  </div>
                  {n.message && (
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {n.message}
                    </p>
                  )}
                  <p className="mt-1 flex items-center gap-1 text-[10px] font-mono text-slate-400">
                    <Clock className="size-2.5" />
                    {formatRelativeTime(n.createdAt)}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
