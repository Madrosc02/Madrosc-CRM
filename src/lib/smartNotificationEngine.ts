import type { SmartTaskWorkspace } from '../types/notifications';

export type ActiveAppWorkspace = 'partner_crm' | 'leads_acquisition';

export const ACTIVE_ENTITY_EVENT = 'madrosc:active-entity';
export const CALL_ACTIVE_STATE_EVENT = 'madrosc:call-active';

const ACKED_ALARMS_KEY = 'madrosc_acked_call_alarms_v2';
const ALARM_LEADER_KEY = 'madrosc_alarm_leader_v1';
const DETOUR_STORAGE_KEY = 'madrosc_call_detour_ctx_v1';
const ACKED_TTL_MS = 7 * 24 * 60 * 60_000; // 7 days
const LEADER_TTL_MS = 12_000; // 12 seconds lease per active tab
const DETOUR_TTL_MS = 2 * 60 * 60_000; // 2 hours

/**
 * Determine which workspace the user is currently viewing based on URL pathname.
 */
export function getActiveWorkspaceFromPath(pathname: string): ActiveAppWorkspace {
  const p = (pathname || '').trim().toLowerCase();
  if (p === '/leads' || p.startsWith('/leads/')) return 'leads_acquisition';
  return 'partner_crm';
}

/**
 * Strict workspace isolation for notifications, badges, popups, and callbacks.
 * - 'partner_crm' items only show inside Partner CRM
 * - 'leads_acquisition' items only show inside Leads & Call Mode (Madrosc Growth)
 * - 'general' internal items stay visible in either workspace
 */
export function matchesActiveWorkspace(
  itemWorkspace: SmartTaskWorkspace | 'Partner CRM' | 'Madrosc Growth' | null | undefined,
  activeWorkspace: ActiveAppWorkspace,
): boolean {
  if (!itemWorkspace || itemWorkspace === 'general') return true;
  if (itemWorkspace === 'Madrosc Growth' || itemWorkspace === 'leads_acquisition') {
    return activeWorkspace === 'leads_acquisition';
  }
  return activeWorkspace === 'partner_crm';
}

export function getWorkspaceLabel(workspace: ActiveAppWorkspace): string {
  return workspace === 'leads_acquisition' ? 'Leads & Call Mode' : 'Partner CRM';
}

export function getOtherWorkspace(workspace: ActiveAppWorkspace): ActiveAppWorkspace {
  return workspace === 'leads_acquisition' ? 'partner_crm' : 'leads_acquisition';
}

/**
 * Strict anti-broadcast ownership guard.
 * Never lets a NULL-owner legacy row or AI-created task pop up on every user's screen.
 */
export function isCallbackOwnedByUser(params: {
  ownerUserId?: string | null;
  ownerName?: string | null;
  currentUserId: string;
  currentUserName: string;
}): boolean {
  const targetUid = (params.ownerUserId || '').trim();
  if (targetUid) {
    return targetUid === params.currentUserId;
  }
  const owner = (params.ownerName || '').trim().toLowerCase();
  const me = (params.currentUserName || '').trim().toLowerCase();
  if (!owner || !me || owner === 'unassigned') return false;
  if (owner === me) return true;
  const ownerTokens = owner.split(/\s+/).filter(Boolean);
  const meTokens = me.split(/\s+/).filter(Boolean);
  return (
    owner.includes(me) ||
    me.includes(owner) ||
    (ownerTokens.length > 0 && meTokens.length > 0 && ownerTokens[0] === meTokens[0] && ownerTokens[0].length >= 3)
  );
}

/**
 * Build a single deterministic dedupe key per scheduled callback (minute precision).
 * Strictly ONE alarm per scheduled time — no duplicate T-5m + T-0m split.
 */
export function computeCallbackDedupeKey(
  entityType: 'lead' | 'customer' | 'task',
  entityId: string,
  scheduledAtIso: string,
): string {
  const ms = new Date(scheduledAtIso).getTime();
  const bucket = Number.isNaN(ms) ? 'invalid' : String(Math.floor(ms / 60_000));
  return `call:${entityType}:${entityId}:${bucket}`;
}

export function computeEntityClusterKey(
  entityType: 'lead' | 'customer' | 'task',
  entityId: string,
): string {
  return `${entityType}:${entityId}`;
}

export function buildTaskActionUrl(
  workspace: SmartTaskWorkspace,
  taskId: string,
  customerId?: string | null,
  leadId?: string | null,
): string {
  if (customerId) return `/call-mode?customerId=${customerId}`;
  if (leadId) return `/leads/call-mode?leadId=${leadId}`;
  if (workspace === 'leads_acquisition') return `/leads/tasks?taskId=${taskId}`;
  return `/tasks?taskId=${taskId}`;
}

/**
 * Count how many OTHER callbacks are already scheduled within ±15 minutes of targetIso.
 * Helps executives avoid booking 30 calls simultaneously at 11:00 AM.
 */
export function countNearbyScheduledCallbacks(
  callbacks: { entityId?: string; scheduledAtIso: string }[],
  targetIso: string | null | undefined,
  excludeEntityId?: string | null,
): number {
  if (!targetIso) return 0;
  const targetMs = new Date(targetIso).getTime();
  if (Number.isNaN(targetMs)) return 0;
  let count = 0;
  for (const cb of callbacks) {
    if (excludeEntityId && cb.entityId === excludeEntityId) continue;
    const ms = new Date(cb.scheduledAtIso).getTime();
    if (!Number.isNaN(ms) && Math.abs(ms - targetMs) <= 15 * 60_000) {
      count += 1;
    }
  }
  return count;
}

/**
 * Persistent cross-tab acknowledged/fired alarm store in localStorage with 7-day TTL.
 */
export function readAckedAlarms(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ACKED_ALARMS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const ts = Number(v);
      if (Number.isFinite(ts) && now - ts < ACKED_TTL_MS) {
        cleaned[k] = ts;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function markAlarmAcked(dedupeKey: string): void {
  if (typeof window === 'undefined' || !dedupeKey) return;
  try {
    const map = readAckedAlarms();
    map[dedupeKey] = Date.now();
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 500);
    localStorage.setItem(ACKED_ALARMS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota issues
  }
}

export function isAlarmAcked(dedupeKey: string): boolean {
  if (!dedupeKey) return false;
  const map = readAckedAlarms();
  return Boolean(map[dedupeKey]);
}

/**
 * Lightweight multi-tab leader lock so opening 3 tabs never inserts 3 duplicate
 * notifications or plays 3 chimes at the same second.
 */
export function tryClaimAlarmLeaderLock(tabId: string, nowMs = Date.now()): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(ALARM_LEADER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabId?: string; expiresAt?: number };
      if (
        parsed?.tabId &&
        parsed.tabId !== tabId &&
        Number(parsed.expiresAt) > nowMs
      ) {
        return false;
      }
    }
    localStorage.setItem(
      ALARM_LEADER_KEY,
      JSON.stringify({ tabId, expiresAt: nowMs + LEADER_TTL_MS }),
    );
    return true;
  } catch {
    return true;
  }
}

/**
 * Detour Return Context (sessionStorage, per browser tab):
 * Used whenever an executive explicitly chooses "Open Full Screen →" from a reminder
 * popup or notification drawer so Call #28 is NEVER lost or overwritten!
 */
export interface CallDetourContext {
  targetEntityType: 'lead' | 'customer';
  targetEntityId: string;
  targetEntityName?: string;
  returnUrl: string;
  returnWorkspace: ActiveAppWorkspace;
  returnLabel: string; // e.g. "Call #28 (Sharma Pharma)" or "Clients"
  returnQueueKey?: string;
  returnEntityId?: string;
  returnIndex?: number;
  createdAt: number;
}

export function saveCallDetourContext(ctx: Omit<CallDetourContext, 'createdAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CallDetourContext = { ...ctx, createdAt: Date.now() };
    sessionStorage.setItem(DETOUR_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage issues
  }
}

export function readCallDetourContext(): CallDetourContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(DETOUR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CallDetourContext;
    if (!parsed?.targetEntityId || !parsed?.returnUrl) return null;
    if (Date.now() - Number(parsed.createdAt || 0) > DETOUR_TTL_MS) {
      sessionStorage.removeItem(DETOUR_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearCallDetourContext(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(DETOUR_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Broadcast active Call Mode entity & live call timer state so GlobalNotificationCenter
 * can suppress popups for the currently viewed account and soften low-priority nudges mid-call.
 */
export function emitActiveCallEntity(entity: {
  entityType: 'lead' | 'customer' | null;
  entityId: string | null;
  entityName?: string | null;
  queueKey?: string | null;
  index?: number | null;
}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(ACTIVE_ENTITY_EVENT, { detail: entity }));
}

export function emitCallActiveState(isLiveCall: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CALL_ACTIVE_STATE_EVENT, { detail: { isLiveCall } }));
}

/**
 * Build a human-friendly label for the return button based on current route/entity.
 */
export function formatDetourReturnLabel(params: {
  pathname: string;
  activeEntityName?: string | null;
  activeIndex?: number | null;
}): string {
  const p = params.pathname || '';
  if (p === '/call-mode' || p === '/leads/call-mode') {
    const num = params.activeIndex !== null && params.activeIndex !== undefined ? `#${params.activeIndex + 1}` : '';
    const nm = params.activeEntityName ? ` (${params.activeEntityName})` : '';
    return `Call ${num}${nm}`.trim() || 'previous call';
  }
  if (p === '/dashboard' || p === '/leads/dashboard') return 'Dashboard';
  if (p === '/clients') return 'Clients';
  if (p === '/leads/pipeline') return 'Pipeline Hub';
  if (p === '/tasks' || p === '/leads/tasks') return 'Tasks';
  if (p.startsWith('/ledger')) return 'Party Ledger';
  if (p.includes('/proforma')) return 'Proforma Builder';
  return 'previous screen';
}

/**
 * Pure helper to determine whether a scheduled call should fire a SINGLE popup right now.
 * - Fires ONLY once at or past scheduled time (within 15-min window, never T-5m duplicate).
 * - Never fires if already acknowledged locally or stamped with reminder_notified_at in DB.
 */
export function shouldFireSingleCallbackAlarm(params: {
  scheduledAtIso: string;
  nowMs?: number;
  staleWindowMs?: number;
  dedupeKey: string;
  ackedMap: Record<string, number>;
  reminderNotifiedAt?: string | null;
  snoozedUntil?: string | null;
}): boolean {
  const nowMs = params.nowMs ?? Date.now();
  const staleWindowMs = params.staleWindowMs ?? 15 * 60_000;
  const targetMs = new Date(params.scheduledAtIso).getTime();
  if (Number.isNaN(targetMs)) return false;

  // Respect snooze window
  if (params.snoozedUntil) {
    const snoozeMs = new Date(params.snoozedUntil).getTime();
    if (!Number.isNaN(snoozeMs) && nowMs < snoozeMs) return false;
  }

  // Strictly single popup at due time (0ms <= overdue <= 15m)
  const diffMs = targetMs - nowMs;
  if (diffMs > 0 || diffMs < -staleWindowMs) return false;

  // Skip if already acknowledged/fired in localStorage across tabs/reloads
  if (params.ackedMap[params.dedupeKey]) return false;

  // Skip if DB already recorded reminder_notified_at at or after the scheduled time
  if (params.reminderNotifiedAt) {
    const notifiedMs = new Date(params.reminderNotifiedAt).getTime();
    if (!Number.isNaN(notifiedMs) && notifiedMs >= targetMs - 60_000) {
      return false;
    }
  }

  return true;
}
