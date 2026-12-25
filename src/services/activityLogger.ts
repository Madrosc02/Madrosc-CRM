import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type ActivityWorkspace = 'partner_crm' | 'leads_acquisition' | 'tasks';

export type ActivityActionType =
  | 'call_logged'
  | 'whatsapp_sent'
  | 'proforma_generated'
  | 'price_list_shared'
  | 'order_booked'
  | 'payment_committed'
  | 'lead_stage_changed'
  | 'task_completed'
  | 'task_created'
  | 'remark_added'
  | 'call_scheduled'
  | 'monopoly_checked';

export interface ActivityMetadata {
  dwell_seconds?: number;
  amount_inr?: number;
  used_ai_polish?: boolean;
  from_stage?: string;
  to_stage?: string;
  remark_length?: number;
  is_connected?: boolean;
  scheduled_for?: string;
  [key: string]: unknown;
}

export interface CrmActivityEvent {
  id: string;
  userId: string | null;
  userEmail: string | null;
  userName: string;
  workspace: ActivityWorkspace;
  actionType: ActivityActionType;
  entityType: 'customer' | 'lead' | 'task' | 'proforma' | null;
  entityId: string | null;
  entityName: string | null;
  districtState: string | null;
  outcome: string | null;
  summaryText: string | null;
  metadata: ActivityMetadata;
  createdAt: string;
  source?: 'ledger' | 'remark' | 'lead_activity' | 'task';
}

export interface ActivitySettings {
  id: string;
  workStartIst: string;
  workEndIst: string;
  dailyCallTarget: number;
  partnerCallTarget: number;
  growthCallTarget: number;
  idleGapMinutes: number;
  lateStartGraceMinutes: number;
  lunchStartIst: string;
  lunchEndIst: string;
  lunchGraceMinutes: number;
}

export const DEFAULT_ACTIVITY_SETTINGS: ActivitySettings = {
  id: 'default',
  workStartIst: '09:30',
  workEndIst: '18:00',
  dailyCallTarget: 50,
  partnerCallTarget: 50,
  growthCallTarget: 50,
  idleGapMinutes: 30,
  lateStartGraceMinutes: 15,
  lunchStartIst: '13:00',
  lunchEndIst: '14:00',
  lunchGraceMinutes: 45,
};

export const ACTIVITY_LOGGED_EVENT = 'madrosc:activity-logged';

export function getIstDateKey(isoOrDate?: string | Date | null): string {
  const dt = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(dt.getTime())) {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function getIstDayBoundsUtc(dateKey: string): { startIso: string; endIso: string } {
  // Explicit +05:30 IST offset for exact 00:00:00 IST to 23:59:59.999 IST bounds
  const start = new Date(`${dateKey}T00:00:00.000+05:30`);
  const end = new Date(`${dateKey}T23:59:59.999+05:30`);
  return {
    startIso: Number.isNaN(start.getTime()) ? new Date().toISOString() : start.toISOString(),
    endIso: Number.isNaN(end.getTime()) ? new Date().toISOString() : end.toISOString(),
  };
}

export function parseTimeToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function getIstMinutesOfDay(iso: string): number {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 0;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return (hh === 24 ? 0 : hh) * 60 + mm;
}

export function getIstHourOfDay(iso: string): number {
  return Math.floor(getIstMinutesOfDay(iso) / 60);
}

export function formatIstTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt
    .toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();
}

export function formatDurationShort(totalSeconds: number | undefined | null): string {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

export function mapActivityEvent(row: any): CrmActivityEvent {
  return {
    id: row.id,
    userId: row.user_id || null,
    userEmail: row.user_email || null,
    userName: row.user_name || (row.user_email || '').split('@')[0] || 'Team',
    workspace: (row.workspace || 'partner_crm') as ActivityWorkspace,
    actionType: (row.action_type || 'remark_added') as ActivityActionType,
    entityType: row.entity_type || null,
    entityId: row.entity_id || null,
    entityName: row.entity_name || null,
    districtState: row.district_state || null,
    outcome: row.outcome || null,
    summaryText: row.summary_text || null,
    metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
    createdAt: row.created_at || new Date().toISOString(),
    source: 'ledger',
  };
}

export interface LogCrmActivityInput {
  userId?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  workspace: ActivityWorkspace;
  actionType: ActivityActionType;
  entityType?: 'customer' | 'lead' | 'task' | 'proforma' | null;
  entityId?: string | null;
  entityName?: string | null;
  districtState?: string | null;
  outcome?: string | null;
  summaryText?: string | null;
  metadata?: ActivityMetadata;
}

/**
 * Silent, non-blocking immutable audit logger.
 * Trade-Secret Firewall: NEVER logs purchase/vendor/manufacturer data.
 */
export async function logCrmActivity(input: LogCrmActivityInput): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    let uid = input.userId || null;
    let email = input.userEmail || null;
    let name = input.userName || null;

    if (!uid) {
      const { data } = await supabase.auth.getUser();
      uid = data?.user?.id || null;
      email = email || data?.user?.email || null;
    }
    if (!uid) return; // RLS requires user_id = auth.uid()
    name = (name || email?.split('@')[0] || 'Executive').trim();

    await supabase.from('crm_activity_events').insert([
      {
        user_id: uid,
        user_email: email,
        user_name: name,
        workspace: input.workspace,
        action_type: input.actionType,
        entity_type: input.entityType || null,
        entity_id: input.entityId || null,
        entity_name: input.entityName ? input.entityName.slice(0, 180) : null,
        district_state: input.districtState ? input.districtState.slice(0, 120) : null,
        outcome: input.outcome ? input.outcome.slice(0, 120) : null,
        summary_text: input.summaryText ? input.summaryText.slice(0, 500) : null,
        metadata: input.metadata || {},
      },
    ]);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(ACTIVITY_LOGGED_EVENT));
    }
  } catch {
    // Silent non-blocking fallback — never interrupts live calling workflow
  }
}

export async function fetchActivitySettings(): Promise<ActivitySettings> {
  if (!isSupabaseConfigured) return DEFAULT_ACTIVITY_SETTINGS;
  try {
    const { data, error } = await supabase
      .from('crm_activity_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();
    if (error || !data) return DEFAULT_ACTIVITY_SETTINGS;
    return {
      id: data.id || 'default',
      workStartIst: data.work_start_ist || '09:30',
      workEndIst: data.work_end_ist || '18:00',
      dailyCallTarget: Number(data.daily_call_target) || 50,
      partnerCallTarget: Number(data.partner_call_target) || 50,
      growthCallTarget: Number(data.growth_call_target) || 50,
      idleGapMinutes: Number(data.idle_gap_minutes) || 30,
      lateStartGraceMinutes: Number(data.late_start_grace_minutes) || 15,
      lunchStartIst: data.lunch_start_ist || '13:00',
      lunchEndIst: data.lunch_end_ist || '14:00',
      lunchGraceMinutes: Number(data.lunch_grace_minutes) || 45,
    };
  } catch {
    return DEFAULT_ACTIVITY_SETTINGS;
  }
}

export async function saveActivitySettings(
  next: ActivitySettings,
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase not configured.' };
  try {
    const { error } = await supabase.from('crm_activity_settings').upsert(
      [
        {
          id: 'default',
          work_start_ist: next.workStartIst,
          work_end_ist: next.workEndIst,
          daily_call_target: Math.max(5, Math.round(next.dailyCallTarget)),
          partner_call_target: Math.max(5, Math.round(next.partnerCallTarget)),
          growth_call_target: Math.max(5, Math.round(next.growthCallTarget)),
          idle_gap_minutes: Math.max(10, Math.round(next.idleGapMinutes)),
          late_start_grace_minutes: Math.max(0, Math.round(next.lateStartGraceMinutes)),
          lunch_start_ist: next.lunchStartIst,
          lunch_end_ist: next.lunchEndIst,
          lunch_grace_minutes: Math.max(15, Math.round(next.lunchGraceMinutes)),
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: 'id' },
    );
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to save settings' };
  }
}

const JUNK_REMARKS = new Set([
  'ok',
  'okay',
  'done',
  'na',
  'n/a',
  'nil',
  'none',
  'call',
  'called',
  'test',
  'testing',
  'talk',
  'talked',
  'fine',
  'good',
  'yes',
  'no',
  'hi',
  'hello',
  'follow up',
  'followup',
  'update',
  'noted',
]);

const FAST_SKIP_OUTCOME_REGEX =
  /(no\s*answer|busy|switched\s*off|not\s*reachable|ringing|unanswered|callback\s*\/\s*busy)/i;

/**
 * Smart Remark Quality Guard (Connected Calls Only).
 * Keeps No Answer / Busy / Switched Off / Not Reachable strictly 1-click fast.
 */
export function checkRemarkQuality(
  outcomeLabel: string,
  remarkText: string,
): { ok: boolean; reason?: string } {
  if (FAST_SKIP_OUTCOME_REGEX.test(outcomeLabel || '')) {
    return { ok: true };
  }
  const cleaned = String(remarkText || '').replace(/\s+/g, ' ').trim();
  const alphaNumOnly = cleaned.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  if (cleaned.length < 12 || alphaNumOnly.length < 10) {
    return {
      ok: false,
      reason:
        'For connected calls, enter a brief remark (at least 12 characters — e.g. interest, amount, or next step).',
    };
  }
  if (JUNK_REMARKS.has(cleaned.toLowerCase()) || JUNK_REMARKS.has(alphaNumOnly)) {
    return {
      ok: false,
      reason: 'Please replace filler text ("ok", "done", "call", etc.) with what was discussed.',
    };
  }
  if (/^(.)\1{4,}$/.test(alphaNumOnly)) {
    return {
      ok: false,
      reason: 'Please enter a meaningful remark instead of repeated characters.',
    };
  }
  return { ok: true };
}

/**
 * Compute expected pace calls at the current IST minute against [workStart, workEnd].
 */
export function computeExpectedCallsNow(
  dailyTarget: number,
  workStartIst = '09:30',
  workEndIst = '18:00',
): number {
  const startMin = parseTimeToMinutes(workStartIst);
  const endMin = parseTimeToMinutes(workEndIst);
  const nowMin = getIstMinutesOfDay(new Date().toISOString());
  if (nowMin <= startMin) return 0;
  if (nowMin >= endMin) return dailyTarget;
  const elapsedFraction = (nowMin - startMin) / Math.max(1, endMin - startMin);
  return Math.max(1, Math.round(dailyTarget * elapsedFraction));
}
