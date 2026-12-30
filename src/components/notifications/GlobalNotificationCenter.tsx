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
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  BellOff,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Layers,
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
  markEntityCallNotificationsHandledInDb,
  markNotificationReadInDb,
  stampTasksReminderNotified,
  syncAllOpenCallbackTasksDueDate,
} from '../../services/smartTasksApi';
import { isAutoSlaFollowup } from '../../lib/leadQueueRules';
import { extractOwnerTag } from '../../lib/pacingAndRouting';
import { updateCustomerNextFollowUp } from '../../services/api';
import { updateLeadFollowupMeta } from '../../services/leadsApi';
import {
  ACTIVE_ENTITY_EVENT,
  buildTaskActionUrl,
  CALL_ACTIVE_STATE_EVENT,
  computeCallbackDedupeKey,
  computeEntityClusterKey,
  countNearbyScheduledCallbacks,
  formatDetourReturnLabel,
  getActiveWorkspaceFromPath,
  getOtherWorkspace,
  getWorkspaceLabel,
  isCallbackOwnedByUser,
  markAlarmAcked,
  matchesActiveWorkspace,
  readAckedAlarms,
  saveCallDetourContext,
  shouldFireSingleCallbackAlarm,
  tryClaimAlarmLeaderLock,
  type ActiveAppWorkspace,
} from '../../lib/smartNotificationEngine';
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
import {
  QuickCallbackHandlerModal,
  type QuickCallbackTarget,
} from './QuickCallbackHandlerModal';

interface ScheduledCallAlert {
  alertKey: string;
  dedupeKey: string;
  entityType: 'lead' | 'customer' | 'task';
  entityId: string;
  workspace: 'Partner CRM' | 'Madrosc Growth';
  name: string;
  phone: string;
  subtitle: string;
  scheduledAtIso: string;
  actionUrl: string;
  taskIds: string[];
  reminderNotifiedAt: string | null;
}

interface LiveCustomerFollowUp {
  id: string;
  firmName: string;
  contact: string;
  tags: string[];
  nextFollowUpAt: string;
  ownerId: string | null;
  note: string | null;
}

interface ActiveEntityInfo {
  entityType: 'lead' | 'customer' | null;
  entityId: string | null;
  entityName?: string | null;
  queueKey?: string | null;
  index?: number | null;
}

interface NotificationContextValue {
  activeWorkspace: ActiveAppWorkspace;
  smartTasks: SmartTask[];
  teamMembers: TeamMember[];
  notifications: CrmNotification[];
  upcomingCallbacks: ScheduledCallAlert[];
  unreadCount: number;
  otherWorkspaceUnreadCount: number;
  otherWorkspaceLabel: string;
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
  openQuickCallbackForNotification: (notif: CrmNotification) => void;
  openQuickCallbackForTask: (task: SmartTask, phone?: string) => void;
  openNotificationWithDetour: (actionUrl: string, targetType?: 'lead' | 'customer', targetId?: string, targetName?: string) => void;
  openSmartTaskModal: (prefill?: SmartTaskModalPrefill) => void;
  closeSmartTaskModal: () => void;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

const SOUND_KEY = 'madrosc_notif_sound_enabled';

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
    gain.gain.exponentialRampToValueAtTime(0.075, ctx.currentTime + 0.03);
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
  const location = useLocation();
  const navigate = useNavigate();
  const { user, userDisplayName, userRole, enterpriseRole, selectWorkspace } = useAuth();
  const { customers } = useApp();
  const { leads, rescheduleLeadFollowup } = useLeads();
  const { addToast } = useToast();

  const activeWorkspace = getActiveWorkspaceFromPath(location.pathname);
  const otherWorkspace = getOtherWorkspace(activeWorkspace);
  const otherWorkspaceLabel = getWorkspaceLabel(otherWorkspace);

  const userId = user?.id || null;
  const userName = (userDisplayName || user?.email?.split('@')[0] || '').trim();
  const isAdminOrManager =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    userRole === 'admin' ||
    userRole === 'manager' ||
    enterpriseRole === 'super_admin' ||
    enterpriseRole === 'sales_manager';

  const [smartTasks, setSmartTasks] = useState<SmartTask[]>([]);
  const [liveCustomerFollowUps, setLiveCustomerFollowUps] = useState<LiveCustomerFollowUp[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [allNotifications, setAllNotifications] = useState<CrmNotification[]>([]);
  const [livePushes, setLivePushes] = useState<CrmNotification[]>([]);
  const [callAlerts, setCallAlerts] = useState<ScheduledCallAlert[]>([]);
  const [quickHandlerTarget, setQuickHandlerTarget] = useState<QuickCallbackTarget | null>(null);
  const [batchDrawerOpen, setBatchDrawerOpen] = useState(false);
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

  const tabIdRef = useRef<string>(`tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const inFlightDedupeRef = useRef<Set<string>>(new Set());
  const lastChimeAtRef = useRef<number>(0);
  const activeEntityRef = useRef<ActiveEntityInfo>({ entityType: null, entityId: null });
  const isLiveCallRef = useRef<boolean>(false);
  const notificationsRef = useRef<CrmNotification[]>(allNotifications);
  notificationsRef.current = allNotifications;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const activeWorkspaceRef = useRef(activeWorkspace);
  activeWorkspaceRef.current = activeWorkspace;
  const locationRef = useRef(location);
  locationRef.current = location;

  const playChimeThrottled = useCallback((urgent = false) => {
    if (!soundEnabledRef.current) return;
    const now = Date.now();
    if (now - lastChimeAtRef.current < 8_000) return;
    lastChimeAtRef.current = now;
    playGentleChime(urgent);
  }, []);

  // Track active entity & live call state from Call Modes
  useEffect(() => {
    const onActiveEntity = (e: Event) => {
      const detail = (e as CustomEvent<ActiveEntityInfo>).detail;
      activeEntityRef.current = detail || { entityType: null, entityId: null };
    };
    const onCallActive = (e: Event) => {
      const detail = (e as CustomEvent<{ isLiveCall?: boolean }>).detail;
      isLiveCallRef.current = Boolean(detail?.isLiveCall);
    };
    window.addEventListener(ACTIVE_ENTITY_EVENT, onActiveEntity);
    window.addEventListener(CALL_ACTIVE_STATE_EVENT, onCallActive);
    return () => {
      window.removeEventListener(ACTIVE_ENTITY_EVENT, onActiveEntity);
      window.removeEventListener(CALL_ACTIVE_STATE_EVENT, onCallActive);
    };
  }, []);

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
      setAllNotifications(list);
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
        .select('id, firm_name, name, contact, tags, next_follow_up_at, next_follow_up_owner_id, next_follow_up_note')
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
            tags: Array.isArray(r.tags) ? r.tags : [],
            nextFollowUpAt: r.next_follow_up_at,
            ownerId: r.next_follow_up_owner_id || null,
            note: r.next_follow_up_note || null,
          })),
      );
    } catch {
      // Non-blocking before Phase 9C SQL migration is run
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setSmartTasks([]);
      setLiveCustomerFollowUps([]);
      setAllNotifications([]);
      setCallAlerts([]);
      setLivePushes([]);
      setTeamMembers([]);
      return;
    }
    void refreshSmartTasks();
    void refreshCustomerFollowUps();
    void refreshNotifications();
    void fetchActiveTeamMembersForTasks().then(setTeamMembers);
  }, [userId, refreshSmartTasks, refreshCustomerFollowUps, refreshNotifications]);

  // Instant re-arm when any Call Mode / Task Modal / Quick Handler schedules or snoozes a callback
  useEffect(() => {
    const onScheduleUpdated = () => {
      void refreshSmartTasks();
      void refreshCustomerFollowUps();
      void refreshNotifications();
      setScheduleVersion((v) => v + 1);
    };
    window.addEventListener(SCHEDULE_UPDATED_EVENT, onScheduleUpdated);
    return () => window.removeEventListener(SCHEDULE_UPDATED_EVENT, onScheduleUpdated);
  }, [refreshSmartTasks, refreshCustomerFollowUps, refreshNotifications]);

  const openNotificationWithDetour = useCallback(
    (actionUrl: string, targetType?: 'lead' | 'customer', targetId?: string, targetName?: string) => {
      if (!actionUrl) return;
      const curLoc = locationRef.current;
      const curEntity = activeEntityRef.current;
      const isCallRoute = actionUrl.startsWith('/call-mode') || actionUrl.startsWith('/leads/call-mode');
      if (isCallRoute && targetType && targetId) {
        const currentUrl = `${curLoc.pathname}${curLoc.search}`;
        if (currentUrl !== actionUrl) {
          saveCallDetourContext({
            targetEntityType: targetType,
            targetEntityId: targetId,
            targetEntityName: targetName,
            returnUrl: currentUrl,
            returnWorkspace: activeWorkspaceRef.current,
            returnLabel: formatDetourReturnLabel({
              pathname: curLoc.pathname,
              activeEntityName: curEntity.entityName,
              activeIndex: curEntity.index,
            }),
            returnQueueKey: curEntity.queueKey || undefined,
            returnEntityId: curEntity.entityId || undefined,
            returnIndex: curEntity.index ?? undefined,
          });
        }
      }
      if (actionUrl.startsWith('/leads')) {
        selectWorkspace('leads_acquisition');
      } else if (actionUrl.startsWith('/call-mode') || actionUrl.startsWith('/dashboard') || actionUrl.startsWith('/tasks')) {
        selectWorkspace('partner_crm');
      }
      navigate(actionUrl);
    },
    [navigate, selectWorkspace],
  );

  // Trigger incoming Realtime notification (NEVER duplicates scheduled_call_due popups!)
  const triggerIncomingAlert = useCallback(
    (notif: CrmNotification) => {
      if (seenNotifIdsRef.current.has(notif.id)) return;
      seenNotifIdsRef.current.add(notif.id);
      setAllNotifications((prev) => [notif, ...prev.filter((x) => x.id !== notif.id)].slice(0, 80));

      // scheduled_call_due is strictly owned by the single-fire callAlerts engine —
      // NEVER double-pop via Realtime echo!
      if (notif.type === 'scheduled_call_due') {
        return;
      }

      // Workspace isolation: only float popups & chime for the currently open workspace
      if (!matchesActiveWorkspace(notif.workspace, activeWorkspaceRef.current)) {
        return;
      }

      // In-Call Focus Mode: keep non-urgent task nudges quietly in the Bell Drawer mid-call
      if (isLiveCallRef.current && notif.priority !== 'Urgent') {
        return;
      }

      setLivePushes((prev) => [notif, ...prev.filter((x) => x.id !== notif.id)].slice(0, 2));
      playChimeThrottled(notif.priority === 'Urgent');

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          const n = new Notification(notif.title, {
            body: notif.message || 'Open Madrosc CRM to view details.',
            tag: notif.dedupeKey || `crm-${notif.id}`,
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

      if (notif.type === 'task_assigned' || notif.type === 'task_completed') {
        void refreshSmartTasks();
      }
    },
    [navigate, refreshSmartTasks, playChimeThrottled],
  );

  // Supabase Realtime push subscription + 60s fallback sync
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
        setAllNotifications(fresh);
      } catch {
        // Ignore transient network errors
      }
    }, 60_000);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      void supabase.removeChannel(channel);
    };
  }, [userId, triggerIncomingAlert, refreshSmartTasks]);

  // Unified entity-clustered upcoming scheduled callbacks (ALL owned callbacks across both workspaces)
  const allUnifiedCallbacks = useMemo<ScheduledCallAlert[]>(() => {
    if (!userId) return [];
    const byCluster = new Map<string, ScheduledCallAlert>();

    const upsert = (item: ScheduledCallAlert) => {
      const targetMs = new Date(item.scheduledAtIso).getTime();
      if (Number.isNaN(targetMs)) return;
      const clusterKey = computeEntityClusterKey(item.entityType, item.entityId);
      const existing = byCluster.get(clusterKey);
      if (!existing) {
        byCluster.set(clusterKey, item);
      } else {
        // Keep the richest entity metadata + merge ALL open taskIds so snooze/complete syncs every row
        const mergedTaskIds = Array.from(new Set([...existing.taskIds, ...item.taskIds]));
        const existingMs = new Date(existing.scheduledAtIso).getTime();
        const useNewTime = Number.isNaN(existingMs) || targetMs < existingMs;
        const chosenIso = useNewTime ? item.scheduledAtIso : existing.scheduledAtIso;
        const dedupeKey = computeCallbackDedupeKey(item.entityType, item.entityId, chosenIso);
        byCluster.set(clusterKey, {
          ...existing,
          scheduledAtIso: chosenIso,
          alertKey: dedupeKey,
          dedupeKey,
          phone: existing.phone || item.phone,
          taskIds: mergedTaskIds,
          reminderNotifiedAt: existing.reminderNotifiedAt || item.reminderNotifiedAt,
          subtitle:
            existing.subtitle && existing.subtitle !== 'Scheduled callback'
              ? existing.subtitle
              : item.subtitle,
        });
      }
    };

    // 1. Partner CRM customers with next_follow_up_at (STRICT owner check!)
    for (const c of liveCustomerFollowUps) {
      const ownerTag = extractOwnerTag(c.tags);
      if (
        !isCallbackOwnedByUser({
          ownerUserId: c.ownerId,
          ownerName: ownerTag,
          currentUserId: userId,
          currentUserName: userName,
        })
      ) {
        continue;
      }
      const dedupeKey = computeCallbackDedupeKey('customer', c.id, c.nextFollowUpAt);
      upsert({
        alertKey: dedupeKey,
        dedupeKey,
        entityType: 'customer',
        entityId: c.id,
        workspace: 'Partner CRM',
        name: c.firmName,
        phone: c.contact,
        subtitle: c.note || 'Scheduled partner callback',
        scheduledAtIso: c.nextFollowUpAt,
        actionUrl: `/call-mode?customerId=${c.id}`,
        taskIds: [],
        reminderNotifiedAt: null,
      });
    }

    // 2. Madrosc Growth leads with next_followup_at (STRICT owner check!)
    for (const lead of leads) {
      if (lead.stage === 'Converted' || lead.stage === 'Lost') continue;
      if (!lead.nextFollowupAt || isAutoSlaFollowup(lead)) continue;
      if (
        !isCallbackOwnedByUser({
          ownerUserId: lead.nextFollowupOwnerId,
          ownerName: lead.assignedTo,
          currentUserId: userId,
          currentUserName: userName,
        })
      ) {
        continue;
      }
      const dedupeKey = computeCallbackDedupeKey('lead', lead.id, lead.nextFollowupAt);
      upsert({
        alertKey: dedupeKey,
        dedupeKey,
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
        actionUrl: `/leads/call-mode?leadId=${lead.id}`,
        taskIds: [],
        reminderNotifiedAt: null,
      });
    }

    // 3. Pending Scheduled Callback tasks (STRICT owner check — zero NULL broadcast!)
    for (const t of smartTasks) {
      if (t.completed) continue;
      if (
        !isCallbackOwnedByUser({
          ownerUserId: t.assignedToUserId,
          ownerName: t.assignedToName,
          currentUserId: userId,
          currentUserName: userName,
        })
      ) {
        continue;
      }
      const linkedCust = t.customerId ? customers.find((c) => c.id === t.customerId) : undefined;
      const linkedLead = t.leadId ? leads.find((l) => l.id === t.leadId) : undefined;
      if (linkedLead && (linkedLead.stage === 'Lost' || linkedLead.stage === 'Converted')) {
        continue;
      }
      const entityType: 'lead' | 'customer' | 'task' = t.customerId
        ? 'customer'
        : t.leadId
          ? 'lead'
          : 'task';
      const entityId = t.customerId || t.leadId || t.id;
      const actionUrl = buildTaskActionUrl(t.workspace, t.id, t.customerId, t.leadId);
      const dedupeKey = computeCallbackDedupeKey(entityType, entityId, t.dueDate);

      upsert({
        alertKey: dedupeKey,
        dedupeKey,
        entityType,
        entityId,
        workspace:
          t.workspace === 'leads_acquisition' || t.leadId ? 'Madrosc Growth' : 'Partner CRM',
        name: t.entityName || t.title || 'Scheduled Task',
        phone: linkedCust?.contact || linkedCust?.phone || linkedLead?.phoneNormalized || '',
        subtitle: t.title || t.task.slice(0, 90),
        scheduledAtIso: t.dueDate,
        actionUrl,
        taskIds: [t.id],
        reminderNotifiedAt: t.reminderNotifiedAt || null,
      });
    }

    return Array.from(byCluster.values()).sort(
      (a, b) => new Date(a.scheduledAtIso).getTime() - new Date(b.scheduledAtIso).getTime(),
    );
  }, [userId, userName, liveCustomerFollowUps, leads, customers, smartTasks]);

  // Workspace-scoped notifications, callbacks, and badges
  const workspaceNotifications = useMemo(
    () => allNotifications.filter((n) => matchesActiveWorkspace(n.workspace, activeWorkspace)),
    [allNotifications, activeWorkspace],
  );

  const upcomingCallbacks = useMemo(() => {
    const minTs = Date.now() - 24 * 60 * 60_000;
    return allUnifiedCallbacks
      .filter((c) => matchesActiveWorkspace(c.workspace, activeWorkspace))
      .filter((c) => new Date(c.scheduledAtIso).getTime() >= minTs)
      .slice(0, 25);
  }, [allUnifiedCallbacks, activeWorkspace]);

  const unreadCount = useMemo(
    () => workspaceNotifications.filter((n) => !n.isRead).length,
    [workspaceNotifications],
  );

  const otherWorkspaceUnreadCount = useMemo(
    () =>
      allNotifications.filter(
        (n) => !n.isRead && n.workspace !== 'general' && !matchesActiveWorkspace(n.workspace, activeWorkspace),
      ).length,
    [allNotifications, activeWorkspace],
  );

  const myPendingBadgeCount = useMemo(() => {
    if (!userId) return 0;
    return smartTasks.filter((t) => {
      if (t.completed) return false;
      if (!matchesActiveWorkspace(t.workspace, activeWorkspace)) return false;
      return isCallbackOwnedByUser({
        ownerUserId: t.assignedToUserId,
        ownerName: t.assignedToName,
        currentUserId: userId,
        currentUserName: userName,
      });
    }).length;
  }, [smartTasks, userId, userName, activeWorkspace]);

  // SINGLE Exact-Time Scheduled Call Alarm Engine (zero T-5m duplicate, multi-tab locked, localStorage + DB idempotent)
  useEffect(() => {
    if (!userId) return undefined;

    const checkAlarms = () => {
      const ackedMap = readAckedAlarms();
      const nowMs = Date.now();
      const nextAlerts: ScheduledCallAlert[] = [];

      for (const item of allUnifiedCallbacks) {
        if (inFlightDedupeRef.current.has(item.dedupeKey)) continue;

        // Suppress popup if the executive is ALREADY looking at that exact lead/partner right now!
        const cur = activeEntityRef.current;
        if (cur.entityType === item.entityType && cur.entityId === item.entityId) {
          continue;
        }

        // Check if an existing DB notification already captured & handled/snoozed this dedupeKey
        const existingDbNotif = notificationsRef.current.find(
          (n) => n.dedupeKey && n.dedupeKey === item.dedupeKey,
        );
        if (existingDbNotif && (existingDbNotif.isRead || existingDbNotif.acknowledgedAt)) {
          markAlarmAcked(item.dedupeKey);
          continue;
        }

        const shouldFire = shouldFireSingleCallbackAlarm({
          scheduledAtIso: item.scheduledAtIso,
          nowMs,
          staleWindowMs: 15 * 60_000,
          dedupeKey: item.dedupeKey,
          ackedMap,
          reminderNotifiedAt: item.reminderNotifiedAt,
          snoozedUntil: existingDbNotif?.snoozedUntil || null,
        });
        if (!shouldFire) continue;

        // Only fire into this tab if leader OR if the item belongs to this active workspace
        inFlightDedupeRef.current.add(item.dedupeKey);
        markAlarmAcked(item.dedupeKey);
        nextAlerts.push(item);
      }

      if (nextAlerts.length === 0) return;

      // Only add floating cards for active workspace
      const wsAlerts = nextAlerts.filter((a) => matchesActiveWorkspace(a.workspace, activeWorkspaceRef.current));
      if (wsAlerts.length > 0) {
        setCallAlerts((prev) => {
          const existingKeys = new Set(prev.map((x) => x.dedupeKey));
          const fresh = wsAlerts.filter((x) => !existingKeys.has(x.dedupeKey));
          return [...fresh, ...prev].slice(0, 12);
        });
        playChimeThrottled(true);
      }

      // Leader-tab election: only 1 open tab persists into DB & fires OS desktop notification!
      const isLeader = tryClaimAlarmLeaderLock(tabIdRef.current);
      if (!isLeader) return;

      for (const a of nextAlerts) {
        const title = `Scheduled Call Due · ${a.name}`;
        const timeLabel = formatCallbackTimeOnly(a.scheduledAtIso);
        const message = `${timeLabel}${a.phone ? ` · ${a.phone}` : ''} — ${a.subtitle}`;
        const targetWs = a.workspace === 'Madrosc Growth' ? 'leads_acquisition' : 'partner_crm';

        // Stamp reminder_notified_at in DB so no other device/refresh re-fires
        void stampTasksReminderNotified(a.taskIds);

        // Insert idempotently into crm_notifications with unique dedupe_key
        void insertCrmNotification({
          recipientUserId: userId,
          senderUserId: null,
          senderName: 'Call Alarm',
          type: 'scheduled_call_due',
          priority: 'High',
          title,
          message,
          workspace: targetWs,
          entityType: a.entityType,
          entityId: a.entityId,
          actionUrl: a.actionUrl,
          dedupeKey: a.dedupeKey,
        }).then((saved) => {
          if (saved) {
            seenNotifIdsRef.current.add(saved.id);
            setAllNotifications((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)].slice(0, 80));
          }
        });

        // Desktop notification with deterministic collapse tag (only for active workspace!)
        if (
          matchesActiveWorkspace(a.workspace, activeWorkspaceRef.current) &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            const n = new Notification(`${a.name} (${timeLabel})`, {
              body: `${a.workspace} · ${a.phone ? `${a.phone} · ` : ''}${a.subtitle}`,
              tag: a.dedupeKey,
            });
            n.onclick = () => {
              window.focus();
              setQuickHandlerTarget({
                dedupeKey: a.dedupeKey,
                entityType: a.entityType,
                entityId: a.entityId,
                workspace: a.workspace,
                name: a.name,
                phone: a.phone,
                subtitle: a.subtitle,
                scheduledAtIso: a.scheduledAtIso,
                actionUrl: a.actionUrl,
                taskIds: a.taskIds,
              });
              n.close();
            };
          } catch {
            // Ignore browser block
          }
        }
      }
    };

    checkAlarms();
    const timer = window.setInterval(checkAlarms, 20_000);
    return () => window.clearInterval(timer);
  }, [userId, allUnifiedCallbacks, scheduleVersion, playChimeThrottled]);

  // Founder/Admin daily check-ins (strict dedupeKey + Partner CRM scoped)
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

      const dedupeKey = `admin_ping:${istDate}:${slot}`;
      if (readAckedAlarms()[dedupeKey]) return;
      const targetTitle =
        slot === 'morning'
          ? '10:00 AM Activity Check-In'
          : 'EOD AI Daily Audit Brief Ready';

      try {
        if (
          notificationsRef.current.some(
            (n) =>
              n.dedupeKey === dedupeKey ||
              (n.title === targetTitle &&
                new Date(n.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === istDate),
          )
        ) {
          markAlarmAcked(dedupeKey);
          return;
        }
        if (!tryClaimAlarmLeaderLock(tabIdRef.current)) return;
        markAlarmAcked(dedupeKey);

        const startIso = new Date(`${istDate}T00:00:00.000+05:30`).toISOString();
        const endIso = new Date(`${istDate}T23:59:59.999+05:30`).toISOString();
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
          dedupeKey,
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
    setAllNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setLivePushes((prev) => prev.filter((n) => n.id !== id));
    if (!id.startsWith('local-call-')) {
      await markNotificationReadInDb(id);
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    if (!userId) return;
    setAllNotifications((prev) =>
      prev.map((n) => (matchesActiveWorkspace(n.workspace, activeWorkspace) ? { ...n, isRead: true } : n)),
    );
    setLivePushes((prev) => prev.filter((n) => !matchesActiveWorkspace(n.workspace, activeWorkspace)));
    await markAllNotificationsReadInDb(userId, activeWorkspace);
  }, [userId, activeWorkspace]);

  const deleteNotification = useCallback(async (id: string) => {
    setAllNotifications((prev) => prev.filter((n) => n.id !== id));
    setLivePushes((prev) => prev.filter((n) => n.id !== id));
    if (!id.startsWith('local-call-')) {
      await deleteNotificationInDb(id);
    }
  }, []);

  const clearAllNotifications = useCallback(async () => {
    if (!userId) return;
    setAllNotifications((prev) => prev.filter((n) => !matchesActiveWorkspace(n.workspace, activeWorkspace)));
    setLivePushes((prev) => prev.filter((n) => !matchesActiveWorkspace(n.workspace, activeWorkspace)));
    await clearAllNotificationsInDb(userId, activeWorkspace);
    addToast(`Cleared ${getWorkspaceLabel(activeWorkspace)} notifications.`, 'info');
  }, [userId, activeWorkspace, addToast]);

  const snoozeNotificationCall = useCallback(
    async (notif: CrmNotification, minutes: number) => {
      const newIso = new Date(Date.now() + minutes * 60_000).toISOString();
      try {
        const entityType = notif.entityType || 'task';
        const entityId = notif.entityId || '';
        const matched = allUnifiedCallbacks.find(
          (c) => c.entityType === entityType && c.entityId === entityId,
        );
        if (entityType === 'lead' && entityId) {
          await rescheduleLeadFollowup(entityId, newIso);
          void updateLeadFollowupMeta(entityId, {
            nextFollowupAt: newIso,
            ownerId: userId,
            note: notif.message || notif.title,
          });
        } else if (entityType === 'customer' && entityId) {
          await updateCustomerNextFollowUp(entityId, {
            nextFollowUpAt: newIso,
            ownerId: userId,
            note: notif.message || notif.title,
          });
        }
        // Sync ALL linked open Scheduled Callback tasks so tasks & entity never drift apart!
        await syncAllOpenCallbackTasksDueDate({
          entityType,
          entityId,
          taskIds: matched?.taskIds,
          newDueDateIso: newIso,
          ownerId: userId,
        });
        if (matched?.dedupeKey) markAlarmAcked(matched.dedupeKey);
        if (notif.dedupeKey) markAlarmAcked(notif.dedupeKey);
        if (userId && entityId) {
          await markEntityCallNotificationsHandledInDb({
            recipientUserId: userId,
            entityType,
            entityId,
            snoozedUntilIso: newIso,
          });
        }
        await markAsRead(notif.id);
        setCallAlerts((prev) => prev.filter((a) => !(a.entityType === entityType && a.entityId === entityId)));
        emitScheduleUpdated();
        addToast(`Snoozed call by ${minutes}m (alarm at ${formatCallbackTimeOnly(newIso)}).`, 'info');
      } catch {
        addToast('Could not snooze call.', 'error');
      }
    },
    [userId, allUnifiedCallbacks, rescheduleLeadFollowup, markAsRead, addToast],
  );

  const openQuickCallbackForNotification = useCallback(
    (notif: CrmNotification) => {
      const entityType = notif.entityType || 'task';
      const entityId = notif.entityId || notif.id;
      const matched = allUnifiedCallbacks.find(
        (c) => c.entityType === entityType && c.entityId === entityId,
      );
      const isGrowth = notif.workspace === 'leads_acquisition';
      const lead = entityType === 'lead' ? leads.find((l) => l.id === entityId) : null;
      const cust = entityType === 'customer' ? customers.find((c) => c.id === entityId) : null;
      const dedupeKey =
        matched?.dedupeKey ||
        notif.dedupeKey ||
        computeCallbackDedupeKey(entityType, entityId, matched?.scheduledAtIso || notif.createdAt);

      void markAsRead(notif.id);
      setQuickHandlerTarget({
        dedupeKey,
        entityType,
        entityId,
        workspace: isGrowth ? 'Madrosc Growth' : 'Partner CRM',
        name:
          matched?.name ||
          lead?.firmName ||
          cust?.firmName ||
          cust?.name ||
          notif.title.replace(/^Scheduled Call Due\s*·\s*/i, ''),
        phone: matched?.phone || lead?.phoneNormalized || cust?.contact || cust?.phone || '',
        subtitle: matched?.subtitle || notif.message || 'Scheduled callback',
        scheduledAtIso: matched?.scheduledAtIso || notif.createdAt,
        actionUrl:
          notif.actionUrl ||
          matched?.actionUrl ||
          (entityType === 'lead' ? `/leads/call-mode?leadId=${entityId}` : `/call-mode?customerId=${entityId}`),
        taskIds: matched?.taskIds || [],
        notificationId: notif.id,
      });
    },
    [allUnifiedCallbacks, leads, customers, markAsRead],
  );

  const openQuickCallbackForTask = useCallback(
    (t: SmartTask, phone?: string) => {
      const entityType: 'lead' | 'customer' | 'task' = t.customerId
        ? 'customer'
        : t.leadId
          ? 'lead'
          : 'task';
      const entityId = t.customerId || t.leadId || t.id;
      const isGrowth = t.workspace === 'leads_acquisition' || Boolean(t.leadId);
      const lead = t.leadId ? leads.find((l) => l.id === t.leadId) : null;
      const cust = t.customerId ? customers.find((c) => c.id === t.customerId) : null;
      const dedupeKey = computeCallbackDedupeKey(entityType, entityId, t.dueDate);
      setQuickHandlerTarget({
        dedupeKey,
        entityType,
        entityId,
        workspace: isGrowth ? 'Madrosc Growth' : 'Partner CRM',
        name: t.entityName || lead?.firmName || cust?.firmName || cust?.name || t.title || 'Task',
        phone: phone || lead?.phoneNormalized || cust?.contact || cust?.phone || '',
        subtitle: t.title || t.task || 'Scheduled callback',
        scheduledAtIso: t.dueDate,
        actionUrl: buildTaskActionUrl(t.workspace, t.id, t.customerId, t.leadId),
        taskIds: [t.id],
      });
    },
    [leads, customers],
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

  const handleDismissAlert = useCallback(
    async (alert: ScheduledCallAlert) => {
      markAlarmAcked(alert.dedupeKey);
      setCallAlerts((prev) => prev.filter((a) => a.dedupeKey !== alert.dedupeKey));
      await Promise.allSettled([
        stampTasksReminderNotified(alert.taskIds),
        userId
          ? markEntityCallNotificationsHandledInDb({
              recipientUserId: userId,
              entityType: alert.entityType,
              entityId: alert.entityId,
            })
          : Promise.resolve(),
      ]);
      setAllNotifications((prev) =>
        prev.map((n) =>
          n.entityType === alert.entityType && n.entityId === alert.entityId
            ? { ...n, isRead: true }
            : n,
        ),
      );
    },
    [userId],
  );

  const handleSnoozeAlert = useCallback(
    async (alert: ScheduledCallAlert, minutes: number) => {
      const newIso = new Date(Date.now() + minutes * 60_000).toISOString();
      markAlarmAcked(alert.dedupeKey);
      setCallAlerts((prev) => prev.filter((a) => a.dedupeKey !== alert.dedupeKey));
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
        await syncAllOpenCallbackTasksDueDate({
          entityType: alert.entityType,
          entityId: alert.entityId,
          taskIds: alert.taskIds,
          newDueDateIso: newIso,
          ownerId: userId,
        });
        if (userId) {
          await markEntityCallNotificationsHandledInDb({
            recipientUserId: userId,
            entityType: alert.entityType,
            entityId: alert.entityId,
            snoozedUntilIso: newIso,
          });
        }
        emitScheduleUpdated();
        addToast(`Snoozed ${alert.name} by ${minutes}m (alarm at ${formatCallbackTimeOnly(newIso)}).`, 'info');
      } catch {
        addToast('Could not snooze reminder.', 'error');
      }
    },
    [userId, rescheduleLeadFollowup, addToast],
  );

  const openQuickFromAlert = useCallback((alert: ScheduledCallAlert) => {
    setBatchDrawerOpen(false);
    setQuickHandlerTarget({
      dedupeKey: alert.dedupeKey,
      entityType: alert.entityType,
      entityId: alert.entityId,
      workspace: alert.workspace,
      name: alert.name,
      phone: alert.phone,
      subtitle: alert.subtitle,
      scheduledAtIso: alert.scheduledAtIso,
      actionUrl: alert.actionUrl,
      taskIds: alert.taskIds,
    });
  }, []);

  const visibleCallAlerts = useMemo(
    () => callAlerts.filter((a) => matchesActiveWorkspace(a.workspace, activeWorkspace)),
    [callAlerts, activeWorkspace],
  );

  const visibleLivePushes = useMemo(
    () => livePushes.filter((n) => matchesActiveWorkspace(n.workspace, activeWorkspace)),
    [livePushes, activeWorkspace],
  );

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
      activeWorkspace,
      smartTasks,
      teamMembers,
      notifications: workspaceNotifications,
      upcomingCallbacks,
      unreadCount,
      otherWorkspaceUnreadCount,
      otherWorkspaceLabel,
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
      openQuickCallbackForNotification,
      openQuickCallbackForTask,
      openNotificationWithDetour,
      openSmartTaskModal,
      closeSmartTaskModal,
    }),
    [
      activeWorkspace,
      smartTasks,
      teamMembers,
      workspaceNotifications,
      upcomingCallbacks,
      unreadCount,
      otherWorkspaceUnreadCount,
      otherWorkspaceLabel,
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
      openQuickCallbackForNotification,
      openQuickCallbackForTask,
      openNotificationWithDetour,
      openSmartTaskModal,
      closeSmartTaskModal,
    ],
  );

  const useBatchCard = visibleCallAlerts.length >= 3;

  return (
    <NotificationContext.Provider value={value}>
      {children}

      {/* Workspace-Scoped Floating Alert Stack (Single popup per call, Batch-collapsed at 3+) */}
      {(visibleLivePushes.length > 0 || visibleCallAlerts.length > 0) && (
        <div className="fixed right-4 top-16 z-[100] flex w-[360px] max-w-[92vw] flex-col gap-2.5 pointer-events-none">
          {useBatchCard ? (
            <div className="pointer-events-auto rounded-xl border border-emerald-300 dark:border-emerald-700 border-l-4 border-l-emerald-600 bg-white dark:bg-slate-900 p-3.5 shadow-2xl text-xs space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-100 dark:bg-emerald-950/60 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    <Layers className="size-2.5" />
                    {visibleCallAlerts.length} Scheduled Callbacks Due
                  </span>
                  <p className="mt-1 font-bold text-slate-900 dark:text-white text-[13px]">
                    Handle calls right here without leaving your screen
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Next: {visibleCallAlerts[0]?.name} ({formatCallbackTimeOnly(visibleCallAlerts[0]?.scheduledAtIso)})
                  </p>
                </div>
                <button
                  type="button"
                  title="Dismiss batch"
                  onClick={() => {
                    visibleCallAlerts.forEach((a) => void handleDismissAlert(a));
                    setBatchDrawerOpen(false);
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openQuickFromAlert(visibleCallAlerts[0])}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                >
                  Handle Next Call →
                </button>
                <button
                  type="button"
                  onClick={() => setBatchDrawerOpen((v) => !v)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {batchDrawerOpen ? 'Hide list' : `View all (${visibleCallAlerts.length})`}
                </button>
              </div>
              {batchDrawerOpen && (
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50">
                  {visibleCallAlerts.map((a) => (
                    <button
                      key={a.dedupeKey}
                      type="button"
                      onClick={() => openQuickFromAlert(a)}
                      className="w-full text-left px-2.5 py-2 hover:bg-white dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                        {a.name}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {formatCallbackTimeOnly(a.scheduledAtIso)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            visibleCallAlerts.map((alert) => (
              <div
                key={alert.dedupeKey}
                onClick={() => openQuickFromAlert(alert)}
                className="pointer-events-auto rounded-xl border border-emerald-200 border-l-4 border-l-emerald-600 dark:border-emerald-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xl text-xs space-y-2 cursor-pointer hover:border-emerald-400 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-100 dark:bg-emerald-950/60 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                        <PhoneCall className="size-2.5" />
                        Scheduled Call Due
                      </span>
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">
                        {alert.workspace}
                      </span>
                    </div>
                    <p className="mt-1 font-bold text-slate-900 dark:text-white text-[13px] truncate">
                      {alert.name}
                    </p>
                    <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                      {formatCallbackTimeOnly(alert.scheduledAtIso)}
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
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDismissAlert(alert);
                    }}
                    title="Dismiss permanently"
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => openQuickFromAlert(alert)}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Handle &amp; Save
                  </button>
                  {alert.phone && (
                    <a
                      href={`tel:${alert.phone}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Phone className="size-3" /> Call
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSnoozeAlert(alert, 10)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    +10m
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSnoozeAlert(alert, 30)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    +30m
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDismissAlert(alert)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
                <p className="text-[10px] text-slate-400">
                  Opens right here — your current call stays untouched
                </p>
              </div>
            ))
          )}

          {visibleLivePushes.map((notif) => (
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
                      openNotificationWithDetour(
                        notif.actionUrl!,
                        notif.entityType === 'lead' || notif.entityType === 'customer' ? notif.entityType : undefined,
                        notif.entityId || undefined,
                        notif.title,
                      );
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

      {/* Expanded In-Place Quick Callback Popup — Save & Done WITHOUT ever leaving your current screen! */}
      <QuickCallbackHandlerModal
        target={quickHandlerTarget}
        nearbyCountForSlot={(iso, excludeId) =>
          countNearbyScheduledCallbacks(allUnifiedCallbacks, iso, excludeId)
        }
        onClose={() => setQuickHandlerTarget(null)}
        onCompleted={(doneTarget) => {
          setCallAlerts((prev) =>
            prev.filter((a) => !(a.entityType === doneTarget.entityType && a.entityId === doneTarget.entityId)),
          );
          setAllNotifications((prev) =>
            prev.map((n) =>
              n.entityType === doneTarget.entityType && n.entityId === doneTarget.entityId
                ? { ...n, isRead: true }
                : n,
            ),
          );
          setQuickHandlerTarget(null);
        }}
        onSnoozed={(snoozedTarget) => {
          setCallAlerts((prev) =>
            prev.filter((a) => !(a.entityType === snoozedTarget.entityType && a.entityId === snoozedTarget.entityId)),
          );
          setQuickHandlerTarget(null);
        }}
        onDismissed={(dismissedTarget) => {
          const matched = callAlerts.find(
            (a) => a.entityType === dismissedTarget.entityType && a.entityId === dismissedTarget.entityId,
          );
          if (matched) {
            void handleDismissAlert(matched);
          } else {
            markAlarmAcked(dismissedTarget.dedupeKey);
            if (userId) {
              void markEntityCallNotificationsHandledInDb({
                recipientUserId: userId,
                entityType: dismissedTarget.entityType,
                entityId: dismissedTarget.entityId,
              });
            }
          }
          setQuickHandlerTarget(null);
        }}
        onOpenFullScreen={(fullTarget) => {
          setCallAlerts((prev) =>
            prev.filter((a) => !(a.entityType === fullTarget.entityType && a.entityId === fullTarget.entityId)),
          );
          setQuickHandlerTarget(null);
          openNotificationWithDetour(
            fullTarget.actionUrl,
            fullTarget.entityType === 'lead' || fullTarget.entityType === 'customer'
              ? fullTarget.entityType
              : undefined,
            fullTarget.entityId,
            fullTarget.name,
          );
        }}
      />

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
 * Workspace-Scoped Top-Right Notification Center Slide-Over Drawer
 * (Partner CRM notifications stay in Partner CRM; Leads & Call Mode stay in Leads & Call Mode).
 */
export const NotificationBellDropdown: React.FC = () => {
  const navigate = useNavigate();
  const { workspaceAccess, selectWorkspace, user } = useAuth();
  const isSuperAdmin = (user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com';
  const canSwitchWorkspace = workspaceAccess === 'both' || isSuperAdmin;

  const {
    activeWorkspace,
    notifications,
    upcomingCallbacks,
    unreadCount,
    otherWorkspaceUnreadCount,
    otherWorkspaceLabel,
    soundEnabled,
    toggleSound,
    desktopPermission,
    requestDesktopPermission,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAllNotifications,
    snoozeNotificationCall,
    openQuickCallbackForNotification,
    openNotificationWithDetour,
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

  const currentWsLabel = getWorkspaceLabel(activeWorkspace);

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
    return (
      <div
        key={n.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          setOpen(false);
          if (isCall) {
            openQuickCallbackForNotification(n);
          } else {
            void markAsRead(n.id);
            if (n.actionUrl) {
              openNotificationWithDetour(
                n.actionUrl,
                n.entityType === 'lead' || n.entityType === 'customer' ? n.entityType : undefined,
                n.entityId || undefined,
                n.title,
              );
            }
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen(false);
            if (isCall) {
              openQuickCallbackForNotification(n);
            } else {
              void markAsRead(n.id);
              if (n.actionUrl) {
                openNotificationWithDetour(n.actionUrl);
              }
            }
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
            <span className="inline-flex items-center gap-1 font-mono text-slate-400">
              <Clock className="size-2.5" />
              {formatRelativeTime(n.createdAt)}
            </span>
          </div>

          {isCall && (
            <div className="flex items-center gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openQuickCallbackForNotification(n);
                }}
                className="rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 py-0.5 text-[10.5px] font-bold text-white cursor-pointer"
              >
                Handle &amp; Save
              </button>
              <button
                type="button"
                onClick={() => void snoozeNotificationCall(n, 10)}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
              >
                +10m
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
        title={`${currentWsLabel} notifications (${unreadCount} unread)`}
        aria-label={`${currentWsLabel} notifications (${unreadCount} unread)`}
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
          <div className="fixed inset-0 z-[120] flex justify-end">
            <div
              className="fixed inset-0 bg-slate-950/25 backdrop-blur-[1px]"
              onClick={() => setOpen(false)}
            />

            <aside
              role="dialog"
              aria-label={`${currentWsLabel} Notifications Center`}
              className="relative z-10 h-full w-full max-w-[400px] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
            >
              <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 px-4 py-3 space-y-2.5 bg-white dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {currentWsLabel}
                    </h2>
                    {unreadCount > 0 && (
                      <span className="shrink-0 rounded-full bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                        {unreadCount} unread
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllAsRead()}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                      >
                        <CheckCheck className="size-3.5" />
                        Read all
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void clearAllNotifications()}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="size-3" />
                        Clear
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

                {/* Preference Strip */}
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

              {/* Scrollable Feed */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 custom-scrollbar">
                {tab === 'calls' && upcomingCallbacks.length > 0 && (
                  <div className="bg-emerald-50/40 dark:bg-emerald-950/15 divide-y divide-slate-100 dark:divide-slate-800">
                    <div className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      Upcoming &amp; Due Callbacks ({upcomingCallbacks.length})
                    </div>
                    {upcomingCallbacks.map((cb) => (
                      <button
                        key={cb.dedupeKey}
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          openQuickCallbackForNotification({
                            id: `cb-${cb.dedupeKey}`,
                            recipientUserId: user?.id || '',
                            senderUserId: null,
                            senderName: 'Call Alarm',
                            type: 'scheduled_call_due',
                            priority: 'High',
                            title: cb.name,
                            message: cb.subtitle,
                            workspace: cb.workspace === 'Madrosc Growth' ? 'leads_acquisition' : 'partner_crm',
                            entityType: cb.entityType,
                            entityId: cb.entityId,
                            actionUrl: cb.actionUrl,
                            dedupeKey: cb.dedupeKey,
                            isRead: true,
                            readAt: null,
                            createdAt: cb.scheduledAtIso,
                          });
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
                          {cb.phone ? `${cb.phone} · ` : ''}
                          {cb.subtitle}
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
                      All caught up in {currentWsLabel}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[240px]">
                      Alerts from other workspaces stay cleanly separated so you stay focused.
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

              {/* Quiet Cross-Workspace Link (Dual-Access Users Only — Zero Intrusive Popups!) */}
              {canSwitchWorkspace && otherWorkspaceUnreadCount > 0 && (
                <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const targetWs = getOtherWorkspace(activeWorkspace);
                      setOpen(false);
                      selectWorkspace(targetWs);
                      navigate(targetWs === 'leads_acquisition' ? '/leads/dashboard' : '/dashboard');
                    }}
                    className="w-full flex items-center justify-between text-[11.5px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                  >
                    <span>
                      {otherWorkspaceUnreadCount} unread in {otherWorkspaceLabel}
                    </span>
                    <ArrowRight className="size-3.5" />
                  </button>
                </div>
              )}
            </aside>
          </div>,
          document.body,
        )}
    </div>
  );
};
