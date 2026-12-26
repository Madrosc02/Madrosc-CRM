import {
  formatIstTime,
  getIstDateKey,
  getIstHourOfDay,
  getIstMinutesOfDay,
  parseTimeToMinutes,
  type ActivityActionType,
  type ActivitySettings,
  type ActivityWorkspace,
  type CrmActivityEvent,
  type ExecutiveActivityOverride,
  type ExecutiveDayStatus,
} from '../services/activityLogger';

export type TimelineFilter =
  | 'all'
  | 'calls'
  | 'whatsapp'
  | 'quotes'
  | 'orders'
  | 'tasks'
  | 'stages';

export type IntegrityFlag =
  | 'Clean'
  | 'Late Start'
  | 'Idle >30m'
  | 'Speed-Click Burst'
  | 'Repeat Dial'
  | 'Short Remarks'
  | '0 Follow-ups'
  | 'On Leave'
  | 'Field Visit';

export interface ExecutiveScoreboardRow {
  key: string;
  userId: string | null;
  userEmail: string | null;
  userName: string;
  workspaces: ActivityWorkspace[];
  dayStatus: ExecutiveDayStatus;
  overrideNote: string | null;
  firstActionIso: string | null;
  lastActionIso: string | null;
  minutesSinceLastAction: number | null;
  liveStatus: 'Active' | 'Idle' | 'Offline';
  isLateStart: boolean;
  longestIdleGapMins: number;
  callsLogged: number;
  uniqueAccountsTouched: number;
  repeatDialCount: number;
  connectedCalls: number;
  unansweredCalls: number;
  connectPct: number;
  whatsappCount: number;
  proformaCount: number;
  orderCount: number;
  paymentPromisedInr: number;
  commercialValueInr: number;
  scheduledCleared: number;
  followUpsSet: number;
  newUncalledTouched: number;
  tasksCompleted: number;
  fastClickCount: number;
  shortRemarkCount: number;
  targetCalls: number;
  disciplineScore: number;
  scoreBreakdown: string;
  integrityFlags: IntegrityFlag[];
  events: CrmActivityEvent[];
}

export interface HourlyRhythmRow {
  key: string;
  userName: string;
  userId: string | null;
  /** Hour index 9..18 (9 AM to 6 PM IST) -> event count */
  countsByHour: Record<number, number>;
  total: number;
}

export type TimelineEntry =
  | {
      kind: 'event';
      id: string;
      event: CrmActivityEvent;
      elapsedMinutesFromPrev: number | null;
    }
  | {
      kind: 'gap';
      id: string;
      gapType: 'idle' | 'lunch';
      minutes: number;
      fromIso: string;
      toIso: string;
      userName: string;
    };

function actionCategory(actionType: ActivityActionType): string {
  if (actionType === 'call_logged' || actionType === 'remark_added') return 'calls';
  if (actionType === 'whatsapp_sent') return 'whatsapp';
  if (actionType === 'proforma_generated' || actionType === 'price_list_shared') return 'quotes';
  if (actionType === 'order_booked' || actionType === 'payment_committed') return 'orders';
  if (actionType === 'task_completed' || actionType === 'task_created') return 'tasks';
  if (actionType === 'lead_stage_changed') return 'stages';
  return 'other';
}

export function matchesTimelineFilter(ev: CrmActivityEvent, filter: TimelineFilter): boolean {
  if (filter === 'all') return true;
  return actionCategory(ev.actionType) === filter;
}

/**
 * Merge immutable `crm_activity_events` with historical rows from `remarks`,
 * `lead_activities`, and `tasks`:
 * - Authoritative ledger events deduplicate legacy rows on `entityId + category` within ±15s
 *   EVEN if legacy `userName` differs (e.g., "info" vs "mirmehrajahmad31" — prevents 2× inflation!).
 * - Legacy-vs-legacy duplicates still require matching `entityId + userName + category` within ±5s.
 */
export function mergeHybridActivityEvents(
  ledgerEvents: CrmActivityEvent[],
  legacyEvents: CrmActivityEvent[],
): CrmActivityEvent[] {
  const result = [...ledgerEvents];
  const indexByKey = new Map<string, number[]>();
  const ledgerByEntityCat = new Map<string, number[]>();

  const registerLegacyOrAll = (ev: CrmActivityEvent, isLedger: boolean) => {
    const ent = (ev.entityId || '').toLowerCase();
    const cat = actionCategory(ev.actionType);
    const ts = new Date(ev.createdAt).getTime();
    if (Number.isNaN(ts)) return;
    const k = `${ent}|${(ev.userName || '').toLowerCase()}|${cat}`;
    const arr = indexByKey.get(k) || [];
    arr.push(ts);
    indexByKey.set(k, arr);

    if (isLedger && ent) {
      const ecKey = `${ent}|${cat}`;
      const ecArr = ledgerByEntityCat.get(ecKey) || [];
      ecArr.push(ts);
      ledgerByEntityCat.set(ecKey, ecArr);
    }
  };

  ledgerEvents.forEach((ev) => registerLegacyOrAll(ev, true));

  for (const leg of legacyEvents) {
    const ent = (leg.entityId || '').toLowerCase();
    const cat = actionCategory(leg.actionType);
    const k = `${ent}|${(leg.userName || '').toLowerCase()}|${cat}`;
    const ts = new Date(leg.createdAt).getTime();
    if (Number.isNaN(ts)) continue;
    const existingExact = indexByKey.get(k) || [];
    const existingLedgerAnyUser = ent ? ledgerByEntityCat.get(`${ent}|${cat}`) || [] : [];
    const isDup =
      existingExact.some((ets) => Math.abs(ets - ts) <= 5_000) ||
      existingLedgerAnyUser.some((ets) => Math.abs(ets - ts) <= 15_000);
    if (!isDup) {
      result.push(leg);
      registerLegacyOrAll(leg, false);
    }
  }

  return result.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

/**
 * Check if a gap between two IST timestamps falls cleanly inside the lunch grace window.
 */
export function classifyGap(
  fromIso: string,
  toIso: string,
  settings: ActivitySettings,
): { minutes: number; type: 'none' | 'idle' | 'lunch' } {
  const fromMs = new Date(fromIso).getTime();
  const toMs = new Date(toIso).getTime();
  if (Number.isNaN(fromMs) || Number.isNaN(toMs) || toMs <= fromMs) {
    return { minutes: 0, type: 'none' };
  }
  // Only evaluate gaps within the SAME IST day inside working hours
  if (getIstDateKey(fromIso) !== getIstDateKey(toIso)) {
    return { minutes: 0, type: 'none' };
  }
  const workStart = parseTimeToMinutes(settings.workStartIst);
  const workEnd = parseTimeToMinutes(settings.workEndIst);
  const fromMin = getIstMinutesOfDay(fromIso);
  const toMin = getIstMinutesOfDay(toIso);
  if (toMin < workStart || fromMin > workEnd) {
    return { minutes: 0, type: 'none' };
  }

  const gapMins = Math.round((toMs - fromMs) / 60_000);
  if (gapMins <= settings.idleGapMinutes) {
    return { minutes: gapMins, type: 'none' };
  }

  const lunchStart = parseTimeToMinutes(settings.lunchStartIst);
  const lunchEnd = parseTimeToMinutes(settings.lunchEndIst);
  const overlapsLunch = fromMin < lunchEnd && toMin > lunchStart;

  if (overlapsLunch && gapMins <= settings.lunchGraceMinutes) {
    return { minutes: gapMins, type: 'lunch' };
  }
  return { minutes: gapMins, type: 'idle' };
}

function isConnectedEvent(ev: CrmActivityEvent): boolean {
  if (typeof ev.metadata?.is_connected === 'boolean') return ev.metadata.is_connected;
  const out = `${ev.outcome || ''} ${ev.summaryText || ''}`.toLowerCase();
  if (/(no\s*answer|busy|switched\s*off|not\s*reachable|ringing|unanswered)/.test(out)) {
    return false;
  }
  return true;
}

/**
 * Weighted Daily Discipline Score (0–100):
 * - 40% Connect / Target Pace
 * - 25% Commercial Output (Quotes / Orders / Payment Commitments)
 * - 20% Next Follow-Up Discipline
 * - 15% Punctuality & Clean Remarks
 */
export function computeDisciplineScore(input: {
  callsLogged: number;
  connectedCalls: number;
  targetCalls: number;
  commercialActions: number;
  followUpsSet: number;
  isLateStart: boolean;
  longestIdleGapMins: number;
  idleThreshold: number;
  shortRemarkCount: number;
  dayStatus: ExecutiveDayStatus;
}): { score: number; breakdown: string } {
  if (input.dayStatus === 'leave' || input.dayStatus === 'field_visit') {
    return { score: 100, breakdown: `Excused (${input.dayStatus === 'leave' ? 'On Leave' : 'Field Visit'})` };
  }
  const tgt = Math.max(1, input.targetCalls);
  const volRatio = Math.min(1, input.callsLogged / tgt);
  const connRatio = input.callsLogged > 0 ? Math.min(1, (input.connectedCalls / input.callsLogged) / 0.5) : 0;
  const partCall = Math.round(40 * (0.65 * volRatio + 0.35 * connRatio));

  const partComm = Math.round(25 * Math.min(1, input.commercialActions / 4));
  const followRatio =
    input.connectedCalls > 0 ? Math.min(1, input.followUpsSet / input.connectedCalls) : input.followUpsSet > 0 ? 1 : 0;
  const partFollow = Math.round(20 * followRatio);

  let partHygiene = 15;
  if (input.isLateStart) partHygiene -= 5;
  if (input.longestIdleGapMins > input.idleThreshold) partHygiene -= 5;
  if (input.shortRemarkCount >= 2) partHygiene -= 5;
  partHygiene = Math.max(0, partHygiene);

  const score = Math.min(100, Math.max(0, partCall + partComm + partFollow + partHygiene));
  return {
    score,
    breakdown: `Calls ${partCall}/40 · Output ${partComm}/25 · Follow-up ${partFollow}/20 · Hygiene ${partHygiene}/15`,
  };
}

export function computeExecutiveScoreboard(
  events: CrmActivityEvent[],
  settings: ActivitySettings,
  isViewingToday: boolean,
  overrides: ExecutiveActivityOverride[] = [],
  dateIstKey?: string,
): ExecutiveScoreboardRow[] {
  const groups = new Map<string, CrmActivityEvent[]>();
  for (const ev of events) {
    const key = ev.userId || ev.userEmail?.toLowerCase() || ev.userName.toLowerCase();
    const list = groups.get(key) || [];
    list.push(ev);
    groups.set(key, list);
  }

  const workStartMin = parseTimeToMinutes(settings.workStartIst);
  const lateCutoffMin = workStartMin + settings.lateStartGraceMinutes;
  const nowMs = Date.now();

  const findOverride = (key: string) => {
    const dateMatch = dateIstKey
      ? overrides.find((o) => o.userKey === key && o.dateIst === dateIstKey)
      : undefined;
    const defMatch = overrides.find((o) => o.userKey === key && !o.dateIst);
    return { dateMatch, defMatch };
  };

  const rows: ExecutiveScoreboardRow[] = [];

  groups.forEach((rawEvents, key) => {
    const asc = [...rawEvents].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    const first = asc[0];
    const last = asc[asc.length - 1];
    const wsSet = new Set<ActivityWorkspace>(asc.map((e) => e.workspace));
    const workspaces = Array.from(wsSet);
    const { dateMatch, defMatch } = findOverride(key);
    const dayStatus: ExecutiveDayStatus = dateMatch?.dayStatus || 'active';
    const overrideNote = dateMatch?.note || defMatch?.note || null;
    const isExcusedDay = dayStatus === 'leave' || dayStatus === 'field_visit';

    const firstMin = getIstMinutesOfDay(first.createdAt);
    const isLateStart = !isExcusedDay && firstMin > lateCutoffMin;

    let longestIdleGapMins = 0;
    let speedBurstDetected = false;
    let windowStart = 0;
    const recentDialByEntity = new Map<string, number[]>();
    let repeatDialCount = 0;
    const uniqueAccounts = new Set<string>();

    for (let i = 0; i < asc.length; i += 1) {
      const ev = asc[i];
      const curTs = new Date(ev.createdAt).getTime();
      if (i > 0 && !isExcusedDay) {
        const g = classifyGap(asc[i - 1].createdAt, ev.createdAt, settings);
        if (g.type === 'idle' && g.minutes > longestIdleGapMins) {
          longestIdleGapMins = g.minutes;
        }
      }
      // Speed-click burst: >5 logs within 3 minutes
      while (curTs - new Date(asc[windowStart].createdAt).getTime() > 3 * 60_000) {
        windowStart += 1;
      }
      if (i - windowStart + 1 > 5) {
        speedBurstDetected = true;
      }

      if (ev.entityId && (ev.entityType === 'customer' || ev.entityType === 'lead')) {
        uniqueAccounts.add(`${ev.entityType}:${ev.entityId}`);
      }
      if (ev.actionType === 'call_logged' && ev.entityId && isConnectedEvent(ev)) {
        const entKey = ev.entityId;
        const hits = (recentDialByEntity.get(entKey) || []).filter((t) => curTs - t <= 30 * 60_000);
        hits.push(curTs);
        recentDialByEntity.set(entKey, hits);
        if (hits.length >= 3) repeatDialCount += 1;
      }
    }

    let callsLogged = 0;
    let connectedCalls = 0;
    let unansweredCalls = 0;
    let whatsappCount = 0;
    let proformaCount = 0;
    let orderCount = 0;
    let paymentPromisedInr = 0;
    let commercialValueInr = 0;
    let scheduledCleared = 0;
    let followUpsSet = 0;
    let fastClickCount = 0;
    let shortRemarkCount = 0;
    let tasksCompleted = 0;
    const newTouchedSet = new Set<string>();

    for (const ev of asc) {
      const amt = Number(ev.metadata?.amount_inr) || 0;
      const dwell = Number(ev.metadata?.dwell_seconds);
      if (Number.isFinite(dwell) && dwell > 0 && dwell < 10) fastClickCount += 1;

      if (ev.actionType === 'call_logged' || ev.actionType === 'remark_added') {
        callsLogged += 1;
        const conn = isConnectedEvent(ev);
        if (conn) {
          connectedCalls += 1;
          const rLen =
            typeof ev.metadata?.remark_length === 'number'
              ? ev.metadata.remark_length
              : (ev.summaryText || '').trim().length;
          if (rLen > 0 && rLen < 12) shortRemarkCount += 1;
        } else {
          unansweredCalls += 1;
        }
        if (ev.metadata?.scheduled_for) followUpsSet += 1;
        if (ev.entityId && ev.metadata?.from_stage === 'New') newTouchedSet.add(ev.entityId);
      } else if (ev.actionType === 'whatsapp_sent') {
        whatsappCount += 1;
      } else if (ev.actionType === 'proforma_generated' || ev.actionType === 'price_list_shared') {
        proformaCount += 1;
        commercialValueInr += amt;
      } else if (ev.actionType === 'order_booked') {
        orderCount += 1;
        commercialValueInr += amt;
      } else if (ev.actionType === 'payment_committed') {
        paymentPromisedInr += amt;
        commercialValueInr += amt;
      } else if (ev.actionType === 'call_scheduled') {
        followUpsSet += 1;
      } else if (ev.actionType === 'task_completed') {
        tasksCompleted += 1;
        if (/scheduled|callback|call/i.test(ev.summaryText || '')) scheduledCleared += 1;
      } else if (ev.actionType === 'lead_stage_changed' && ev.metadata?.from_stage === 'New' && ev.entityId) {
        newTouchedSet.add(ev.entityId);
      }
    }

    const minutesSinceLast = Math.max(
      0,
      Math.round((nowMs - new Date(last.createdAt).getTime()) / 60_000),
    );
    const liveStatus: ExecutiveScoreboardRow['liveStatus'] = !isViewingToday
      ? 'Offline'
      : minutesSinceLast <= 15
        ? 'Active'
        : minutesSinceLast <= 120
          ? 'Idle'
          : 'Offline';

    const baseTarget =
      workspaces.length === 1 && workspaces[0] === 'partner_crm'
        ? settings.partnerCallTarget
        : workspaces.length === 1 && workspaces[0] === 'leads_acquisition'
          ? settings.growthCallTarget
          : settings.dailyCallTarget;
    const targetCalls = dateMatch?.customCallTarget || defMatch?.customCallTarget || baseTarget;

    const { score: disciplineScore, breakdown: scoreBreakdown } = computeDisciplineScore({
      callsLogged,
      connectedCalls,
      targetCalls,
      commercialActions: proformaCount + orderCount + (paymentPromisedInr > 0 ? 1 : 0),
      followUpsSet,
      isLateStart,
      longestIdleGapMins,
      idleThreshold: settings.idleGapMinutes,
      shortRemarkCount,
      dayStatus,
    });

    const integrityFlags: IntegrityFlag[] = [];
    if (dayStatus === 'leave') {
      integrityFlags.push('On Leave');
    } else if (dayStatus === 'field_visit') {
      integrityFlags.push('Field Visit');
    } else {
      if (isLateStart) integrityFlags.push('Late Start');
      if (longestIdleGapMins > settings.idleGapMinutes) integrityFlags.push('Idle >30m');
      if (speedBurstDetected || fastClickCount >= 3) integrityFlags.push('Speed-Click Burst');
      if (repeatDialCount > 0) integrityFlags.push('Repeat Dial');
      if (shortRemarkCount >= 2) integrityFlags.push('Short Remarks');
      if (callsLogged >= 5 && followUpsSet === 0) integrityFlags.push('0 Follow-ups');
      if (integrityFlags.length === 0) integrityFlags.push('Clean');
    }

    rows.push({
      key,
      userId: first.userId,
      userEmail: first.userEmail,
      userName: last.userName || first.userName,
      workspaces,
      dayStatus,
      overrideNote,
      firstActionIso: first.createdAt,
      lastActionIso: last.createdAt,
      minutesSinceLastAction: isViewingToday ? minutesSinceLast : null,
      liveStatus,
      isLateStart,
      longestIdleGapMins,
      callsLogged,
      uniqueAccountsTouched: uniqueAccounts.size,
      repeatDialCount,
      connectedCalls,
      unansweredCalls,
      connectPct: callsLogged > 0 ? Math.round((connectedCalls / callsLogged) * 100) : 0,
      whatsappCount,
      proformaCount,
      orderCount,
      paymentPromisedInr,
      commercialValueInr,
      scheduledCleared: Math.max(scheduledCleared, connectedCalls > 0 && followUpsSet > 0 ? 1 : 0),
      followUpsSet,
      newUncalledTouched: newTouchedSet.size,
      tasksCompleted,
      fastClickCount,
      shortRemarkCount,
      targetCalls,
      disciplineScore,
      scoreBreakdown,
      integrityFlags,
      events: asc,
    });
  });

  return rows.sort(
    (a, b) => b.disciplineScore - a.disciplineScore || b.callsLogged - a.callsLogged,
  );
}

export const HEATMAP_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;

export function buildHourlyHeatmap(
  rows: ExecutiveScoreboardRow[],
  mode: 'calls' | 'all' = 'all',
): HourlyRhythmRow[] {
  return rows.map((row) => {
    const countsByHour: Record<number, number> = {};
    for (const h of HEATMAP_HOURS) countsByHour[h] = 0;
    let total = 0;
    for (const ev of row.events) {
      if (mode === 'calls' && ev.actionType !== 'call_logged' && ev.actionType !== 'remark_added') {
        continue;
      }
      const h = getIstHourOfDay(ev.createdAt);
      if (h in countsByHour) {
        countsByHour[h] += 1;
        total += 1;
      }
    }
    return {
      key: row.key,
      userName: row.userName,
      userId: row.userId,
      countsByHour,
      total,
    };
  });
}

export function buildTimelineWithGaps(
  events: CrmActivityEvent[],
  settings: ActivitySettings,
  order: 'newest' | 'oldest',
  showGapDividers: boolean,
): TimelineEntry[] {
  const asc = [...events].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  const items: TimelineEntry[] = [];

  for (let i = 0; i < asc.length; i += 1) {
    const ev = asc[i];
    let elapsedMins: number | null = null;
    if (i > 0) {
      const prev = asc[i - 1];
      const sameUser =
        (ev.userId && ev.userId === prev.userId) ||
        ev.userName.toLowerCase() === prev.userName.toLowerCase();
      if (sameUser && getIstDateKey(prev.createdAt) === getIstDateKey(ev.createdAt)) {
        const g = classifyGap(prev.createdAt, ev.createdAt, settings);
        elapsedMins = g.minutes;
        if (showGapDividers && (g.type === 'idle' || g.type === 'lunch')) {
          items.push({
            kind: 'gap',
            id: `gap-${prev.id}-${ev.id}`,
            gapType: g.type,
            minutes: g.minutes,
            fromIso: prev.createdAt,
            toIso: ev.createdAt,
            userName: ev.userName,
          });
        }
      }
    }
    items.push({
      kind: 'event',
      id: ev.id,
      event: ev,
      elapsedMinutesFromPrev: elapsedMins,
    });
  }

  return order === 'newest' ? items.reverse() : items;
}

export function buildLocalFallbackEodBrief(
  dateIst: string,
  rows: ExecutiveScoreboardRow[],
  settings: ActivitySettings,
): string {
  const totalCalls = rows.reduce((s, r) => s + r.callsLogged, 0);
  const totalConn = rows.reduce((s, r) => s + r.connectedCalls, 0);
  const totalVal = rows.reduce((s, r) => s + r.commercialValueInr, 0);
  const alerts = rows.filter((r) => !r.integrityFlags.includes('Clean'));
  const top = rows[0];

  return [
    `### 1. Top Performers & Commercial Output`,
    rows.length === 0
      ? `- No sales activity logged yet for **${dateIst}**.`
      : `- **Team Total:** ${totalCalls} calls (${totalConn} connected, ${totalCalls > 0 ? Math.round((totalConn / totalCalls) * 100) : 0}% connect rate) · ₹${Math.round(totalVal).toLocaleString('en-IN')} commercial value.`,
    top
      ? `- **Top Caller:** ${top.userName} (${top.callsLogged}/${top.targetCalls} calls · ${top.whatsappCount} WhatsApp · ${top.proformaCount} quotes).`
      : '',
    '',
    `### 2. Pipeline Leakage & Missed Commitments`,
    `- Executives below daily target (${settings.dailyCallTarget} calls): ${
      rows.filter((r) => r.callsLogged < r.targetCalls).map((r) => `${r.userName} (${r.callsLogged})`).join(', ') || 'None'
    }.`,
    '',
    `### 3. Pacing, Idle & Integrity Alerts`,
    alerts.length === 0
      ? `- All active executives stayed within work window (${settings.workStartIst}–${settings.workEndIst} IST) and idle thresholds.`
      : alerts
          .map((r) => `- **${r.userName}:** ${r.integrityFlags.join(', ')} (First: ${r.firstActionIso ? formatIstTime(r.firstActionIso) : '—'}, Max idle: ${r.longestIdleGapMins}m).`)
          .join('\n'),
    '',
    `### 4. Tomorrow ${settings.workStartIst} AM Huddle Action Items`,
    `- Confirm all reps start dialing before ${settings.workStartIst}–09:45 AM IST.`,
    `- Review pending quotes/proformas and follow up on unanswered leads.`,
  ]
    .filter(Boolean)
    .join('\n');
}
