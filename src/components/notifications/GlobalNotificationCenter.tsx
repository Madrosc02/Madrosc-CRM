import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Phone,
  PhoneCall,
  Trash2,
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
  clearAllNotificationsInDb,
  deleteNotificationInDb,
  fetchActiveTeamMembersForTasks,
  fetchAllSmartTasks,
  fetchMyCrmNotifications,
  insertCrmNotification,
  mapCrmNotification,
  markAllNotificationsReadInDb,
  markNotificationReadInDb,
  updateSmartTask,
} from '../../services/smartTasksApi';
import { isAutoSlaFollowup } from '../../lib/leadQueueRules';
import { updateCustomerNextFollowUp } from '../../services/api';
import { updateLeadFollowupMeta } from '../../services/leadsApi';
import {
  emitScheduleUpdated,
  formatCallbackIst,
  formatCallbackTimeOnly,
  SCHEDULE_UPDATED_EVENT,
} from '../common/FollowUpDateTimePicker';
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
  workspace: 'Partner CRM' | 'Madrosc Growth';
  name: string;
  phone: string;
  subtitle: string;
  scheduledAtIso: string;
  stage: 'soon' | 'due';
  actionUrl: string;
  taskId?: string;
}

interface LiveCustomerFollowUp {
  id: string;
  firmName: string;
  contact: string;
  nextFollowUpAt: string;
  ownerId: string | null;
  note: string | null;
}

interface NotificationContextValue {
  smartTasks: SmartTask[];
  teamMembers: TeamMember[];
  notifications: CrmNotification[];
  upcomingCallbacks: ScheduledCallAlert[];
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
  deleteNotification: (id: string) => Promise<void>;
  clearAllNotifications: () => Promise<void>;
  snoozeNotificationCall: (notif: CrmNotification, minutes: number) => Promise<void>;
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

let sharedAudioCtx: AudioContext | null = null;

function playGentleChime(urgent = false) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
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
  const { user, userDisplayName, userRole, enterpriseRole } = useAuth();
  const { customers } = useApp();
  const { leads, rescheduleLeadFollowup } = useLeads();
  const { addToast } = useToast();

  const userId = user?.id || null;
  const userName = (userDisplayName || user?.email?.split('@')[0] || '').trim().toLowerCase();
  const isAdminOrManager =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    userRole === 'admin' ||
    userRole === 'manager' ||
    enterpriseRole === 'super_admin' ||
    enterpriseRole === 'sales_manager';

  const [smartTasks, setSmartTasks] = useState<SmartTask[]>([]);
  const [liveCustomerFollowUps, setLiveCustomerFollowUps] = useState<LiveCustomerFollowUp[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [notifications, setNotifications] = useState<CrmNotification[]>([]);
  const [livePushes, setLivePushes] = useState<CrmNotification[]>([]);
  const [callAlerts, setCallAlerts] = useState<ScheduledCallAlert[]>([]);
  const [scheduleVersion, setScheduleVersion] = useState(0);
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
  const notificationsRef = useRef<CrmNotification[]>(notifications);
  notificationsRef.current = notifications;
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

  const refreshCustomerFollowUps = useCallback(async () => {
    if (!userId || !isSupabaseConfigured) return;
    try {
      const { data, error } = await supabase
        .from('customers')
        .select('id, firm_name, name, contact, next_follow_up_at, next_follow_up_owner_id, next_follow_up_note')
        .not('next_follow_up_at', 'is', null)
        .limit(500);
      if (error || !Array.isArray(data)) {
        return;
      }
      setLiveCustomerFollowUps(
        data
          .filter((r: any) => Boolean(r.next_follow_up_at))
          .map((r: any) => ({
            id: r.id,
            firmName: r.firm_name || r.name || 'Partner',
            contact: r.contact || '',
            nextFollowUpAt: r.next_follow_up_at,
            ownerId: r.next_follow_up_owner_id || null,
            note: r.next_follow_up_note || null,
          })),
      );
    } catch {
      // Non-blocking before Phase 9C SQL migration is run
    }
  }, [userId]);

  // Initial load of tasks, team directory, customer callbacks & notifications
  useEffect(() => {
    if (!userId) {
      setSmartTasks([]);
      setLiveCustomerFollowUps([]);
      setNotifications([]);
      setTeamMembers([]);
      return;
    }
    void refreshSmartTasks();
    void refreshCustomerFollowUps();
    void refreshNotifications();
    void fetchActiveTeamMembersForTasks().then(setTeamMembers);
  }, [userId, refreshSmartTasks, refreshCustomerFollowUps, refreshNotifications]);

  // Instant re-arm when any Call Mode screen schedules or snoozes a callback
  useEffect(() => {
    const onScheduleUpdated = () => {
      void refreshSmartTasks();
      void refreshCustomerFollowUps();
      setScheduleVersion((v) => v + 1);
    };
    window.addEventListener(SCHEDULE_UPDATED_EVENT, onScheduleUpdated);
    return () => window.removeEventListener(SCHEDULE_UPDATED_EVENT, onScheduleUpdated);
  }, [refreshSmartTasks, refreshCustomerFollowUps]);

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

    let cancelled = false;
    const pollTimer = window.setInterval(async () => {
      try {
        const fresh = await fetchMyCrmNotifications(userId);
        if (cancelled) return;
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
      cancelled = true;
      window.clearInterval(pollTimer);
      void supabase.removeChannel(channel);
    };
  }, [userId, triggerIncomingAlert, refreshSmartTasks]);

  // Unified deduplicated upcoming scheduled callbacks (used by Alarm Engine + Bell tab)
  const unifiedCallbacks = useMemo<ScheduledCallAlert[]>(() => {
    if (!userId) return [];
    const byKey = new Map<string, ScheduledCallAlert>();

    const upsert = (item: ScheduledCallAlert) => {
      const targetMs = new Date(item.scheduledAtIso).getTime();
      if (Number.isNaN(targetMs)) return;
      const minuteBucket = Math.floor(targetMs / 60_000);
      const dedupeKey = `${item.entityType}:${item.entityId}:${minuteBucket}`;
      const existing = byKey.get(dedupeKey);
      if (!existing) {
        byKey.set(dedupeKey, item);
      } else {
        // Keep the richest record (preserve taskId & phone if present)
        byKey.set(dedupeKey, {
          ...existing,
          phone: existing.phone || item.phone,
          taskId: existing.taskId || item.taskId,
          subtitle:
            existing.subtitle && existing.subtitle !== 'Scheduled callback'
              ? existing.subtitle
              : item.subtitle,
        });
      }
    };

    // 1. Partner CRM customers with next_follow_up_at
    for (const c of liveCustomerFollowUps) {
      if (c.ownerId && c.ownerId !== userId) continue;
      upsert({
        alertKey: `cust:${c.id}:${c.nextFollowUpAt}`,
        entityType: 'customer',
        entityId: c.id,
        workspace: 'Partner CRM',
        name: c.firmName,
        phone: c.contact,
        subtitle: c.note || 'Scheduled partner callback',
        scheduledAtIso: c.nextFollowUpAt,
        stage: 'due',
        actionUrl: `/call-mode?customerId=${c.id}`,
      });
    }

    // 2. Madrosc Growth leads with next_followup_at
    for (const lead of leads) {
      if (lead.stage === 'Converted' || lead.stage === 'Lost') continue;
      if (!lead.nextFollowupAt || isAutoSlaFollowup(lead)) continue;
      const ownerIdMatch = !lead.nextFollowupOwnerId || lead.nextFollowupOwnerId === userId;
      const owner = (lead.assignedTo || '').trim().toLowerCase();
      const ownerNameMatch = !owner || !userName || owner.includes(userName) || userName.includes(owner);
      if (!ownerIdMatch && !ownerNameMatch) continue;

      upsert({
        alertKey: `lead:${lead.id}:${lead.nextFollowupAt}`,
        entityType: 'lead',
        entityId: lead.id,
        workspace: 'Madrosc Growth',
        name: lead.firmName,
        phone: lead.phoneNormalized || '',
        subtitle:
          lead.nextFollowupNote ||
          lead.lastCallDisposition ||
          `${lead.district || ''} ${lead.state || ''}`.trim() ||
          'Scheduled lead callback',
        scheduledAtIso: lead.nextFollowupAt,
        stage: 'due',
        actionUrl: `/leads/call-mode?queue=scheduled&leadId=${lead.id}`,
      });
    }

    // 3. Pending Scheduled Callback tasks (and any due assigned task)
    for (const t of smartTasks) {
      if (t.completed) continue;
      if (t.assignedToUserId && t.assignedToUserId !== userId) continue;
      const linkedCust = t.customerId ? customers.find((c) => c.id === t.customerId) : undefined;
      const linkedLead = t.leadId ? leads.find((l) => l.id === t.leadId) : undefined;
      // Dead / Lost and Converted leads must NEVER resurface in live calling alarms
      if (linkedLead && (linkedLead.stage === 'Lost' || linkedLead.stage === 'Converted')) {
        continue;
      }
      const entityType: 'lead' | 'customer' | 'task' = t.customerId
        ? 'customer'
        : t.leadId
          ? 'lead'
          : 'task';
      const entityId = t.customerId || t.leadId || t.id;
      const actionUrl = t.customerId
        ? `/call-mode?customerId=${t.customerId}`
        : t.leadId
          ? `/leads/call-mode?leadId=${t.leadId}`
          : `/tasks?taskId=${t.id}`;

      upsert({
        alertKey: `task:${t.id}:${t.dueDate}`,
        entityType,
        entityId,
        workspace:
          t.workspace === 'leads_acquisition' || t.leadId ? 'Madrosc Growth' : 'Partner CRM',
        name: t.entityName || t.title || 'Scheduled Task',
        phone: linkedCust?.contact || linkedCust?.phone || linkedLead?.phoneNormalized || '',
        subtitle: t.title || t.task.slice(0, 90),
        scheduledAtIso: t.dueDate,
        stage: 'due',
        actionUrl,
        taskId: t.id,
      });
    }

    return Array.from(byKey.values()).sort(
      (a, b) => new Date(a.scheduledAtIso).getTime() - new Date(b.scheduledAtIso).getTime(),
    );
  }, [userId, userName, liveCustomerFollowUps, leads, customers, smartTasks]);

  const upcomingCallbacks = useMemo(() => {
    const minTs = Date.now() - 24 * 60 * 60_000;
    return unifiedCallbacks
      .filter((c) => new Date(c.scheduledAtIso).getTime() >= minTs)
      .slice(0, 25);
  }, [unifiedCallbacks]);

  // Exact-time Scheduled Call Alarm Engine (every 20s + immediate refresh on schedule events)
  useEffect(() => {
    if (!userId) return undefined;

    const checkAlarms = () => {
      const nowMs = Date.now();
      const soonWindowMs = 5 * 60_000;
      const staleLimitMs = 15 * 60_000;
      const nextAlerts: ScheduledCallAlert[] = [];

      for (const item of unifiedCallbacks) {
        const targetMs = new Date(item.scheduledAtIso).getTime();
        if (Number.isNaN(targetMs)) continue;
        const diffMs = targetMs - nowMs;

        let stage: 'soon' | 'due' | null = null;
        if (diffMs <= 0 && diffMs >= -staleLimitMs) stage = 'due';
        else if (diffMs > 0 && diffMs <= soonWindowMs) stage = 'soon';
        if (!stage) continue;

        const minuteBucket = Math.floor(targetMs / 60_000);
        const alertKey = `${item.entityType}:${item.entityId}:${minuteBucket}:${stage}`;
        if (firedAlarmsRef.current.has(alertKey)) continue;
        firedAlarmsRef.current.add(alertKey);
        nextAlerts.push({ ...item, alertKey, stage });
      }

      if (nextAlerts.length > 0) {
        saveFiredAlarms(firedAlarmsRef.current);
        setCallAlerts((prev) => [...nextAlerts, ...prev].slice(0, 3));
        if (soundEnabledRef.current) playGentleChime(nextAlerts.some((a) => a.stage === 'due'));

        // Phase 9E: Persist every scheduled call alert into public.crm_notifications
        // with strict deduplication across memory & existing recent notifications (no duplicates across tabs!)
        for (const a of nextAlerts) {
          const title =
            a.stage === 'due'
              ? `Scheduled Call Due · ${a.name}`
              : `Upcoming Call in 5 min · ${a.name}`;
          const timeLabel = formatCallbackTimeOnly(a.scheduledAtIso);
          const message = `${timeLabel}${a.phone ? ` · ${a.phone}` : ''} — ${a.subtitle}`;
          const alreadySaved = notificationsRef.current.some(
            (n) =>
              n.type === 'scheduled_call_due' &&
              n.entityId === a.entityId &&
              n.title === title &&
              (n.message || '').startsWith(timeLabel),
          );
          if (!alreadySaved) {
            const tempId = `local-call-${a.alertKey}`;
            const optimistic: CrmNotification = {
              id: tempId,
              recipientUserId: userId,
              senderUserId: null,
              senderName: 'Call Alarm',
              type: 'scheduled_call_due',
              priority: a.stage === 'due' ? 'High' : 'Medium',
              title,
              message,
              workspace: a.workspace === 'Madrosc Growth' ? 'leads_acquisition' : 'partner_crm',
              entityType: a.entityType,
              entityId: a.entityId,
              actionUrl: a.actionUrl,
              isRead: false,
              readAt: null,
              createdAt: new Date().toISOString(),
            };
            seenNotifIdsRef.current.add(tempId);
            setNotifications((prev) => [optimistic, ...prev].slice(0, 60));

            void insertCrmNotification({
              recipientUserId: userId,
              senderUserId: null,
              senderName: 'Call Alarm',
              type: 'scheduled_call_due',
              priority: a.stage === 'due' ? 'High' : 'Medium',
              title,
              message,
              workspace: a.workspace === 'Madrosc Growth' ? 'leads_acquisition' : 'partner_crm',
              entityType: a.entityType,
              entityId: a.entityId,
              actionUrl: a.actionUrl,
            }).then((saved) => {
              if (saved) {
                seenNotifIdsRef.current.add(saved.id);
                setNotifications((prev) =>
                  prev.map((x) => (x.id === tempId ? saved : x)),
                );
              }
            });
          }
        }

        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          for (const a of nextAlerts) {
            try {
              const n = new Notification(
                a.stage === 'due'
                  ? `Scheduled call due: ${a.name} (${formatCallbackTimeOnly(a.scheduledAtIso)})`
                  : `Upcoming call in 5 min: ${a.name} (${formatCallbackTimeOnly(a.scheduledAtIso)})`,
                { body: `${a.workspace} · ${a.phone ? `${a.phone} · ` : ''}${a.subtitle}` },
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
    const timer = window.setInterval(checkAlarms, 20_000);
    return () => window.clearInterval(timer);
  }, [userId, unifiedCallbacks, scheduleVersion, navigate]);

  // Phase 10B: Founder/Admin-only non-spamming daily alerts (10:00 AM IST check-in & 6:15 PM IST EOD Brief)
  useEffect(() => {
    if (!userId || !isAdminOrManager || !isSupabaseConfigured) return undefined;

    const checkFounderSchedule = async () => {
      const now = new Date();
      const istDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(now);
      const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
      const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
      const minsOfDay = (hh === 24 ? 0 : hh) * 60 + mm;

      const slot: 'morning' | 'eod' | null =
        minsOfDay >= 10 * 60 && minsOfDay < 13 * 60
          ? 'morning'
          : minsOfDay >= 18 * 60 + 15
            ? 'eod'
            : null;
      if (!slot) return;

      const dedupeKey =
        slot === 'morning'
          ? `madrosc_admin_ping_${istDate}_1000`
          : `madrosc_admin_ping_${istDate}_1815`;
      try {
        if (localStorage.getItem(dedupeKey) === '1') return;
        const targetTitle =
          slot === 'morning'
            ? '10:00 AM Activity Check-In'
            : 'EOD AI Daily Audit Brief Ready';
        if (
          notificationsRef.current.some(
            (n) =>
              n.title === targetTitle &&
              new Date(n.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === istDate,
          )
        ) {
          localStorage.setItem(dedupeKey, '1');
          return;
        }
        localStorage.setItem(dedupeKey, '1');

        const startIso = new Date(`${istDate}T00:00:00.000+05:30`).toISOString();
        const endIso = new Date(`${istDate}T23:59:59.999+05:30`).toISOString();
        const { count: existingCount } = await supabase
          .from('crm_notifications')
          .select('id', { count: 'exact', head: true })
          .eq('recipient_user_id', userId)
          .eq('title', targetTitle)
          .gte('created_at', startIso)
          .lte('created_at', endIso);
        if ((existingCount || 0) > 0) return;

        const [remRes, leadRes] = await Promise.allSettled([
          supabase.from('remarks').select('id', { count: 'exact', head: true }).gte('timestamp', startIso).lte('timestamp', endIso),
          supabase.from('lead_activities').select('id', { count: 'exact', head: true }).gte('created_at', startIso).lte('created_at', endIso),
        ]);
        const totalCallsToday =
          (remRes.status === 'fulfilled' ? remRes.value.count || 0 : 0) +
          (leadRes.status === 'fulfilled' ? leadRes.value.count || 0 : 0);

        const message =
          slot === 'morning'
            ? totalCallsToday > 0
              ? `${totalCallsToday} call${totalCallsToday === 1 ? '' : 's'} logged so far today across Partner CRM & Growth. Open Activity Monitor to review team attendance.`
              : 'No calls logged yet as of 10:00 AM IST. Open Activity Monitor to check team status.'
            : `Day wrapped with ${totalCallsToday} logged call${totalCallsToday === 1 ? '' : 's'}. Open Activity Monitor to generate your AI Daily Audit Brief.`;

        const saved = await insertCrmNotification({
          recipientUserId: userId,
          senderUserId: null,
          senderName: 'Activity Monitor',
          type: 'task_nudge',
          priority: 'Medium',
          title: targetTitle,
          message,
          workspace: 'partner_crm',
          entityType: 'task',
          entityId: null,
          actionUrl: '/activity',
        });
        if (saved) triggerIncomingAlert(saved);
      } catch {
        // Non-blocking
      }
    };

    void checkFounderSchedule();
    const timer = window.setInterval(() => void checkFounderSchedule(), 60_000);
    return () => window.clearInterval(timer);
  }, [userId, isAdminOrManager, triggerIncomingAlert]);

  const markAsRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setLivePushes((prev) => prev.filter((n) => n.id !== id));
    if (!id.startsWith('local-call-')) {
      await markNotificationReadInDb(id);
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    if (!userId) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setLivePushes([]);
    await markAllNotificationsReadInDb(userId);
  }, [userId]);

  const deleteNotification = useCallback(async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    setLivePushes((prev) => prev.filter((n) => n.id !== id));
    if (!id.startsWith('local-call-')) {
      await deleteNotificationInDb(id);
    }
  }, []);

  const clearAllNotifications = useCallback(async () => {
    if (!userId) return;
    setNotifications([]);
    setLivePushes([]);
    await clearAllNotificationsInDb(userId);
    addToast('All notifications cleared.', 'info');
  }, [userId, addToast]);

  const snoozeNotificationCall = useCallback(
    async (notif: CrmNotification, minutes: number) => {
      const newIso = new Date(Date.now() + minutes * 60_000).toISOString();
      try {
        if (notif.entityType === 'lead' && notif.entityId) {
          await rescheduleLeadFollowup(notif.entityId, newIso);
          void updateLeadFollowupMeta(notif.entityId, {
            nextFollowupAt: newIso,
            ownerId: userId,
            note: notif.message || notif.title,
          });
        } else if (notif.entityType === 'customer' && notif.entityId) {
          await updateCustomerNextFollowUp(notif.entityId, {
            nextFollowUpAt: newIso,
            ownerId: userId,
            note: notif.message || notif.title,
          });
        }
        await markAsRead(notif.id);
        emitScheduleUpdated();
        addToast(`Snoozed call by ${minutes}m (alarm at ${formatCallbackTimeOnly(newIso)}).`, 'info');
      } catch {
        addToast('Could not snooze call.', 'error');
      }
    },
    [userId, rescheduleLeadFollowup, markAsRead, addToast],
  );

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
      if (alert.entityType === 'lead') {
        await rescheduleLeadFollowup(alert.entityId, newIso);
        void updateLeadFollowupMeta(alert.entityId, {
          nextFollowupAt: newIso,
          ownerId: userId,
          note: alert.subtitle,
        });
      } else if (alert.entityType === 'customer') {
        await updateCustomerNextFollowUp(alert.entityId, {
          nextFollowUpAt: newIso,
          ownerId: userId,
          note: alert.subtitle,
        });
      }
      if (alert.taskId) {
        await updateSmartTask(alert.taskId, { dueDateIso: newIso });
      }
      emitScheduleUpdated();
      addToast(`Snoozed ${alert.name} by ${minutes}m (alarm at ${formatCallbackTimeOnly(newIso)}).`, 'info');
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
      upcomingCallbacks,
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
      deleteNotification,
      clearAllNotifications,
      snoozeNotificationCall,
      openSmartTaskModal,
      closeSmartTaskModal,
    }),
    [
      smartTasks,
      teamMembers,
      notifications,
      upcomingCallbacks,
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
      deleteNotification,
      clearAllNotifications,
      snoozeNotificationCall,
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
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider ${
                        alert.stage === 'due'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      <PhoneCall className="size-2.5" />
                      {alert.stage === 'due' ? 'Scheduled Call Due Now' : 'Upcoming Call in 5 min'}
                    </span>
                    <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">
                      {alert.workspace}
                    </span>
                  </div>
                  <p className="mt-1 font-bold text-slate-900 dark:text-white text-[13px] truncate">
                    {alert.name}
                  </p>
                  <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                    Scheduled: {formatCallbackTimeOnly(alert.scheduledAtIso)}
                    {alert.phone ? (
                      <span className="font-mono text-slate-700 dark:text-slate-200"> · {alert.phone}</span>
                    ) : null}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                    {alert.subtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCallAlerts((prev) => prev.filter((a) => a.alertKey !== alert.alertKey))}
                  title="Dismiss"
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
                    <Phone className="size-3" /> Call Now
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void handleSnoozeAlert(alert, 10)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                >
                  Snooze +10m
                </button>
                <button
                  type="button"
                  onClick={() => void handleSnoozeAlert(alert, 30)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                >
                  Snooze +30m
                </button>
                <button
                  type="button"
                  onClick={() => setCallAlerts((prev) => prev.filter((a) => a.alertKey !== alert.alertKey))}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold text-slate-500 hover:bg-slate-50 cursor-pointer"
                >
                  Dismiss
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
 * Phase 9E: Laptop-Style Top-Right Notification Center Slide-Over Drawer
 * (Single unified Notification Center for BOTH Partner CRM & Madrosc Growth).
 */
export const NotificationBellDropdown: React.FC = () => {
  const navigate = useNavigate();
  const {
    notifications,
    upcomingCallbacks,
    unreadCount,
    soundEnabled,
    toggleSound,
    desktopPermission,
    requestDesktopPermission,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAllNotifications,
    snoozeNotificationCall,
  } = useNotifications();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'unread' | 'calls' | 'tasks'>('all');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const filtered = useMemo(() => {
    if (tab === 'unread') return notifications.filter((n) => !n.isRead);
    if (tab === 'calls') return notifications.filter((n) => n.type === 'scheduled_call_due');
    if (tab === 'tasks') return notifications.filter((n) => n.type !== 'scheduled_call_due');
    return notifications;
  }, [notifications, tab]);

  const grouped = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayTs = startOfToday.getTime();
    const today: CrmNotification[] = [];
    const earlier: CrmNotification[] = [];
    for (const n of filtered) {
      const ts = new Date(n.createdAt).getTime();
      if (!Number.isNaN(ts) && ts >= todayTs) today.push(n);
      else earlier.push(n);
    }
    return { today, earlier };
  }, [filtered]);

  const renderNotifIcon = (n: CrmNotification) => {
    if (n.type === 'scheduled_call_due') {
      return (
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
          <PhoneCall className="size-4" />
        </span>
      );
    }
    if (n.type === 'task_completed') {
      return (
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-green-100 dark:bg-green-950/60 text-green-700 dark:text-green-300">
          <CheckCircle2 className="size-4" />
        </span>
      );
    }
    const tone =
      n.priority === 'Urgent'
        ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
        : n.priority === 'High'
          ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
          : 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300';
    return (
      <span className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg ${tone}`}>
        <ClipboardCheck className="size-4" />
      </span>
    );
  };

  const renderCard = (n: CrmNotification) => {
    const isCall = n.type === 'scheduled_call_due';
    const workspaceLabel = n.workspace === 'leads_acquisition' ? 'Madrosc Growth' : 'Partner CRM';
    return (
      <div
        key={n.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          void markAsRead(n.id);
          setOpen(false);
          if (n.actionUrl) navigate(n.actionUrl);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            void markAsRead(n.id);
            setOpen(false);
            if (n.actionUrl) navigate(n.actionUrl);
          }
        }}
        className={`group relative flex gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${
          !n.isRead
            ? 'bg-blue-50/55 dark:bg-indigo-950/25 hover:bg-blue-50 dark:hover:bg-indigo-950/40'
            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
        }`}
      >
        {renderNotifIcon(n)}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2 pr-5">
            <p
              className={`text-xs leading-snug ${
                !n.isRead
                  ? 'font-bold text-slate-900 dark:text-white'
                  : 'font-semibold text-slate-700 dark:text-slate-300'
              }`}
            >
              {n.title}
            </p>
            {!n.isRead && (
              <span className="mt-1 size-2 shrink-0 rounded-full bg-blue-600 dark:bg-emerald-400" />
            )}
          </div>
          {n.message && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
              {n.message}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
            <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-semibold text-slate-600 dark:text-slate-300">
              {workspaceLabel}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-400">
              <Clock className="size-2.5" />
              {formatRelativeTime(n.createdAt)}
            </span>
          </div>

          {isCall && (
            <div className="flex items-center gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
              {n.actionUrl && (
                <button
                  type="button"
                  onClick={() => {
                    void markAsRead(n.id);
                    setOpen(false);
                    navigate(n.actionUrl!);
                  }}
                  className="rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 py-0.5 text-[10.5px] font-bold text-white cursor-pointer"
                >
                  Open Call
                </button>
              )}
              <button
                type="button"
                onClick={() => void snoozeNotificationCall(n, 10)}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
              >
                Snooze +10m
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          aria-label="Clear notification"
          title="Dismiss notification"
          onClick={(e) => {
            e.stopPropagation();
            void deleteNotification(n.id);
          }}
          className="absolute right-2.5 top-2.5 rounded p-1 text-slate-400 opacity-70 hover:opacity-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-white cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex items-center justify-center rounded-md border border-border bg-card p-2 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer transition-colors"
        title={`Notifications (${unreadCount} unread)`}
        aria-label={`Notifications (${unreadCount} unread)`}
      >
        <Bell className="size-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex min-w-[17px] h-[17px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9.5px] font-bold text-white tabular-nums shadow-sm animate-pulse">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[95] flex justify-end">
            {/* Click-outside backdrop */}
            <div
              className="fixed inset-0 bg-slate-950/25 backdrop-blur-[1px]"
              onClick={() => setOpen(false)}
            />

            {/* Right-Side Action Center Drawer */}
            <aside
              role="dialog"
              aria-label="Notifications Center"
              className="relative z-10 h-full w-full max-w-[400px] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
            >
              {/* Sticky Header */}
              <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 px-4 py-3 space-y-2.5 bg-white dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Notifications
                    </h2>
                    {unreadCount > 0 && (
                      <span className="rounded-full bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                        {unreadCount} unread
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllAsRead()}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                      >
                        <CheckCheck className="size-3.5" />
                        Mark all read
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void clearAllNotifications()}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="size-3" />
                        Clear all
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      aria-label="Close notifications"
                      className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                </div>

                {/* Compact 1-Line Preference Strip */}
                <div className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-700/70">
                  <button
                    type="button"
                    onClick={toggleSound}
                    className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:text-indigo-600 cursor-pointer"
                  >
                    {soundEnabled ? (
                      <Volume2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <VolumeX className="size-3.5 text-slate-400" />
                    )}
                    <span>Sound: {soundEnabled ? 'On' : 'Off'}</span>
                  </button>

                  {desktopPermission === 'granted' ? (
                    <span className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Desktop Alerts: On
                    </span>
                  ) : desktopPermission === 'denied' ? (
                    <span className="text-[10.5px] font-semibold text-slate-400">
                      Desktop Alerts: Blocked
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void requestDesktopPermission()}
                      className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Enable Desktop Alerts
                    </button>
                  )}
                </div>

                {/* Filter Pills */}
                <div className="flex items-center gap-1 text-[11px]">
                  {[
                    { id: 'all' as const, label: 'All' },
                    { id: 'unread' as const, label: `Unread (${unreadCount})` },
                    { id: 'calls' as const, label: 'Calls' },
                    { id: 'tasks' as const, label: 'Tasks' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id)}
                      className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
                        tab === t.id
                          ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable Feed Grouped by Today & Earlier */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 custom-scrollbar">
                {tab === 'calls' && upcomingCallbacks.length > 0 && (
                  <div className="bg-emerald-50/40 dark:bg-emerald-950/15 divide-y divide-slate-100 dark:divide-slate-800">
                    <div className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      Upcoming &amp; Due Callbacks ({upcomingCallbacks.length})
                    </div>
                    {upcomingCallbacks.map((cb) => (
                      <button
                        key={cb.alertKey}
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          navigate(cb.actionUrl);
                        }}
                        className="w-full text-left px-4 py-2.5 hover:bg-white dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {cb.name}
                          </span>
                          <span className="shrink-0 rounded bg-emerald-100 dark:bg-emerald-950/60 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                            {formatCallbackIst(cb.scheduledAtIso)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {cb.workspace}
                          {cb.phone ? ` · ${cb.phone}` : ''} · {cb.subtitle}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                {filtered.length === 0 && (tab !== 'calls' || upcomingCallbacks.length === 0) ? (
                  <div className="h-full flex flex-col items-center justify-center px-6 py-16 text-center gap-2">
                    <span className="inline-flex size-12 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400">
                      <BellOff className="size-6" />
                    </span>
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      All caught up — no notifications
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[240px]">
                      Task alerts, nudges, and scheduled call alarms will appear here automatically.
                    </p>
                  </div>
                ) : (
                  <>
                    {grouped.today.length > 0 && (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        <div className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-800/90 px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Today
                        </div>
                        {grouped.today.map(renderCard)}
                      </div>
                    )}
                    {grouped.earlier.length > 0 && (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        <div className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-800/90 px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Earlier
                        </div>
                        {grouped.earlier.map(renderCard)}
                      </div>
                    )}
                  </>
                )}
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </div>
  );
};
