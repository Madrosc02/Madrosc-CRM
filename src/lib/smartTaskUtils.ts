import type { SmartTask, SmartTaskPriority } from '../types/notifications';

export type TaskIntentTag = 'quality' | 'collection' | 'retry' | 'order' | null;
export type TaskTimeBucket = 'overdue' | 'today' | 'upcoming' | 'completed';

/**
 * Returns true strictly when a task is explicitly assigned/tagged to the current user.
 * NEVER lumps unrelated NULL-owner legacy/AI tasks into an Admin's personal "My Tasks" queue!
 */
export function isStrictlyAssignedToMe(
  task: Pick<SmartTask, 'assignedToUserId' | 'assignedToName'>,
  currentUserId: string | null | undefined,
  currentUserName: string | null | undefined,
): boolean {
  if (task.assignedToUserId) {
    return Boolean(currentUserId && task.assignedToUserId === currentUserId);
  }
  const owner = (task.assignedToName || '').trim().toLowerCase();
  const me = (currentUserName || '').trim().toLowerCase();
  if (!owner || !me || owner === 'unassigned') return false;
  return owner === me;
}

/**
 * Returns true for orphan/legacy/onboarding tasks with no explicit owner UUID or name.
 */
export function isUnassignedTask(
  task: Pick<SmartTask, 'assignedToUserId' | 'assignedToName'>,
): boolean {
  if (task.assignedToUserId) return false;
  const owner = (task.assignedToName || '').trim().toLowerCase();
  return !owner || owner === 'unassigned';
}

/**
 * Returns true when the current user created/delegated this task for someone else
 * (or created it as unassigned and wants to track follow-through).
 */
export function isAllocatedByMe(
  task: Pick<SmartTask, 'createdByUserId' | 'assignedToUserId' | 'assignedToName'>,
  currentUserId: string | null | undefined,
  currentUserName: string | null | undefined,
): boolean {
  if (!currentUserId || task.createdByUserId !== currentUserId) return false;
  return !isStrictlyAssignedToMe(task, currentUserId, currentUserName);
}

/**
 * Strict IST "Completed Today" check — NEVER falls back to dueDate (fixes false inflation).
 */
export function isCompletedTodayIst(
  task: Pick<SmartTask, 'completed' | 'completedAt'>,
  nowMs = Date.now(),
): boolean {
  if (!task.completed || !task.completedAt) return false;
  const doneDate = new Date(task.completedAt);
  if (Number.isNaN(doneDate.getTime())) return false;
  const nowDate = new Date(nowMs);
  return (
    doneDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) ===
    nowDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  );
}

/**
 * Determine canonical entity grouping key for duplicate detection and Partner/Lead grouping.
 */
export function getTaskEntityKey(
  task: Pick<SmartTask, 'customerId' | 'leadId' | 'entityName'>,
): string | null {
  if (task.customerId) return `c:${task.customerId}`;
  if (task.leadId) return `l:${task.leadId}`;
  const cleanName = (task.entityName || '').trim().toLowerCase();
  if (cleanName && cleanName !== 'internal task' && cleanName !== 'general / internal') {
    return `n:${cleanName}`;
  }
  return null;
}

/**
 * Finds groups of 2+ open callback/retry tasks linked to the same partner or lead,
 * keeping the NEWEST (latest dueDate) task and returning older duplicates to close cleanly.
 */
export function findDuplicateOpenTasks(
  tasks: SmartTask[],
): { keep: SmartTask; duplicates: SmartTask[]; entityKey: string }[] {
  const buckets = new Map<string, SmartTask[]>();
  for (const t of tasks) {
    if (t.completed) continue;
    const key = getTaskEntityKey(t);
    if (!key) continue;
    const cat = (t.category || '').toLowerCase();
    const title = (t.title || t.task || '').toLowerCase();
    const isCallbackish =
      cat === 'scheduled callback' ||
      title.includes('scheduled callback') ||
      title.includes('retry call') ||
      title.includes('re-attempt call') ||
      title.includes('callback busy') ||
      title.includes('no answer');
    if (!isCallbackish) continue;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(t);
  }

  const groups: { keep: SmartTask; duplicates: SmartTask[]; entityKey: string }[] = [];
  for (const [entityKey, items] of buckets.entries()) {
    if (items.length < 2) continue;
    const sorted = [...items].sort(
      (a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime(),
    );
    groups.push({
      entityKey,
      keep: sorted[0],
      duplicates: sorted.slice(1),
    });
  }
  return groups;
}

/**
 * Flag overdue tasks that need an Admin nudge (>24h overdue or delegated >4h overdue).
 */
export function needsAdminNudge(
  task: Pick<SmartTask, 'completed' | 'dueDate' | 'assignedToUserId' | 'createdByUserId' | 'reminderNotifiedAt'>,
  currentUserId: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (task.completed) return false;
  if (!task.assignedToUserId || task.assignedToUserId === currentUserId) return false;
  const dueMs = new Date(task.dueDate).getTime();
  if (Number.isNaN(dueMs) || dueMs >= nowMs) return false;
  const overdueMs = nowMs - dueMs;
  const thresholdMs =
    task.createdByUserId && task.createdByUserId === currentUserId
      ? 4 * 3_600_000
      : 24 * 3_600_000;
  return overdueMs >= thresholdMs;
}

/**
 * Strip legacy bracket tags like "[Repeat Order Call|High|Unassigned] ..." cleanly.
 */
export function parseTaskPresentation(task: SmartTask): {
  headline: string;
  body: string | null;
  displayCategory: string;
  parsedPriority: SmartTaskPriority | null;
  intent: TaskIntentTag;
} {
  const rawTitle = (task.title || task.task || '').trim();
  const bracketRe = /^\[([^\]|]+)(?:\|([^\]|]+))?(?:\|([^\]]+))?\]\s*/;
  const match = bracketRe.exec(rawTitle);

  let headline = rawTitle;
  let parsedCategory: string | null = null;
  let parsedPriority: SmartTaskPriority | null = null;

  if (match) {
    parsedCategory = match[1]?.replace(/^TaskType:\s*/i, '').trim() || null;
    const rawPri = match[2]?.replace(/^Priority:\s*/i, '').trim();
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
  let intent: TaskIntentTag = null;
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

export function getTaskTimeBucket(
  task: Pick<SmartTask, 'completed' | 'dueDate'>,
  nowMs: number,
  endTodayMs: number,
): TaskTimeBucket {
  if (task.completed) return 'completed';
  const ms = new Date(task.dueDate).getTime();
  if (Number.isNaN(ms)) return 'upcoming';
  if (ms < nowMs) return 'overdue';
  if (ms <= endTodayMs) return 'today';
  return 'upcoming';
}

export function getIstDateKeyOffset(offsetDays = 0): string {
  const ref = new Date(Date.now() + offsetDays * 86_400_000);
  return ref.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function buildIstSnoozeIso(option: '2h' | 'today5' | 'tmrw11' | 'plus2d'): string {
  if (option === '2h') {
    return new Date(Date.now() + 2 * 3_600_000).toISOString();
  }
  if (option === 'today5') {
    const candidate = new Date(`${getIstDateKeyOffset(0)}T17:00:00+05:30`);
    if (candidate.getTime() <= Date.now() + 15 * 60_000) {
      return new Date(`${getIstDateKeyOffset(1)}T11:00:00+05:30`).toISOString();
    }
    return candidate.toISOString();
  }
  if (option === 'tmrw11') {
    return new Date(`${getIstDateKeyOffset(1)}T11:00:00+05:30`).toISOString();
  }
  return new Date(`${getIstDateKeyOffset(2)}T11:00:00+05:30`).toISOString();
}
