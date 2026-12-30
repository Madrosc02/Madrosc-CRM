import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { logCrmActivity } from './activityLogger';
import type {
  CrmNotification,
  CrmNotificationType,
  SmartTask,
  SmartTaskCategory,
  SmartTaskPriority,
  SmartTaskWorkspace,
  TeamMember,
} from '../types/notifications';

const PRIORITY_SET = new Set<SmartTaskPriority>(['Urgent', 'High', 'Medium', 'Low']);

function normalizePriority(val: unknown): SmartTaskPriority {
  const s = String(val || 'Medium');
  return PRIORITY_SET.has(s as SmartTaskPriority) ? (s as SmartTaskPriority) : 'Medium';
}

function isMissingSchemaError(err: any): boolean {
  const msg = String(err?.message || err?.code || '');
  return /column .* does not exist|relation .* does not exist|PGRST204|PGRST205|42P01|42703|schema cache/i.test(msg);
}

export function mapSmartTask(row: any): SmartTask {
  return {
    id: row.id,
    title: row.title || null,
    task: row.task || row.title || '',
    priority: normalizePriority(row.priority),
    category: (row.category || 'Follow-Up') as SmartTaskCategory,
    workspace: (row.workspace || (row.lead_id ? 'leads_acquisition' : 'partner_crm')) as SmartTaskWorkspace,
    dueDate: row.due_date,
    completed: Boolean(row.completed),
    assignedToUserId: row.assigned_to_user_id || null,
    assignedToName: row.assigned_to_name || null,
    assignedToRole: row.assigned_to_role || null,
    createdByUserId: row.created_by_user_id || null,
    createdByName: row.created_by_name || null,
    customerId: row.customer_id || null,
    customerName: row.customer_name || null,
    leadId: row.lead_id || null,
    entityName: row.entity_name || row.customer_name || null,
    completedAt: row.completed_at || null,
    completedByUserId: row.completed_by_user_id || null,
    completionNote: row.completion_note || null,
    reminderNotifiedAt: row.reminder_notified_at || null,
  };
}

export function mapCrmNotification(row: any): CrmNotification {
  return {
    id: row.id,
    recipientUserId: row.recipient_user_id,
    senderUserId: row.sender_user_id || null,
    senderName: row.sender_name || null,
    type: (row.type || 'task_assigned') as CrmNotificationType,
    priority: normalizePriority(row.priority),
    title: row.title || 'CRM Notification',
    message: row.message || null,
    workspace: (row.workspace || 'partner_crm') as SmartTaskWorkspace,
    entityType: row.entity_type || null,
    entityId: row.entity_id || null,
    actionUrl: row.action_url || null,
    dedupeKey: row.dedupe_key || null,
    acknowledgedAt: row.acknowledged_at || null,
    snoozedUntil: row.snoozed_until || null,
    isRead: Boolean(row.is_read),
    readAt: row.read_at || null,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function isManagementRole(role?: string, enterpriseRole?: string, email?: string): boolean {
  const e = (email || '').toLowerCase();
  const r = (role || '').toLowerCase();
  const er = (enterpriseRole || '').toLowerCase();
  return (
    e === 'mirmehrajahmad31@gmail.com' ||
    er === 'super_admin' ||
    er === 'sales_manager' ||
    r === 'admin' ||
    r === 'manager' ||
    r === 'partner'
  );
}

export async function fetchActiveTeamMembersForTasks(): Promise<TeamMember[]> {
  if (!isSupabaseConfigured) return [];
  try {
    const { data, error } = await supabase.rpc('fetch_active_team_members', { p_workspace: null });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((r: any) => ({
        userId: r.user_id,
        email: r.email || '',
        displayName: r.display_name || (r.email || '').split('@')[0] || 'User',
        role: r.role || 'user',
        enterpriseRole: r.enterprise_role || 'inside_sales_executive',
        workspaceAccess: r.workspace_access || 'both',
        isActive: r.is_active !== false,
        isManagement: isManagementRole(r.role, r.enterprise_role, r.email),
      }));
    }
  } catch {
    // Fallback below
  }

  try {
    const { data, error } = await supabase.from('user_roles').select('*');
    if (error || !Array.isArray(data)) return [];
    return data
      .filter((r: any) => r.is_active !== false && (r.status || 'approved') === 'approved')
      .map((r: any) => ({
        userId: r.user_id,
        email: r.email || '',
        displayName: r.display_name || r.name || (r.email || '').split('@')[0] || 'User',
        role: r.role || 'user',
        enterpriseRole: r.enterprise_role || 'inside_sales_executive',
        workspaceAccess: r.workspace_access || 'both',
        isActive: true,
        isManagement: isManagementRole(r.role, r.enterprise_role, r.email),
      }))
      .sort((a, b) => Number(b.isManagement) - Number(a.isManagement) || a.displayName.localeCompare(b.displayName));
  } catch {
    return [];
  }
}

export async function fetchAllSmartTasks(): Promise<SmartTask[]> {
  if (!isSupabaseConfigured) return [];
  const all: any[] = [];
  const chunkSize = 1000;
  for (let i = 0; i < 25; i += 1) {
    const from = i * chunkSize;
    const to = from + chunkSize - 1;
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .order('due_date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to);
    if (error) {
      if (isMissingSchemaError(error)) return [];
      throw error;
    }
    const batch = data || [];
    all.push(...batch);
    if (batch.length < chunkSize) break;
  }
  return all.map(mapSmartTask);
}

export async function insertCrmNotification(input: {
  recipientUserId: string;
  senderUserId?: string | null;
  senderName?: string | null;
  type: CrmNotificationType;
  priority: SmartTaskPriority;
  title: string;
  message?: string | null;
  workspace?: SmartTaskWorkspace;
  entityType?: 'task' | 'customer' | 'lead' | null;
  entityId?: string | null;
  actionUrl?: string | null;
  dedupeKey?: string | null;
}): Promise<CrmNotification | null> {
  if (!isSupabaseConfigured || !input.recipientUserId) return null;
  try {
    const baseRow: Record<string, any> = {
      recipient_user_id: input.recipientUserId,
      sender_user_id: input.senderUserId || null,
      sender_name: input.senderName || null,
      type: input.type,
      priority: input.priority || 'Medium',
      title: input.title,
      message: input.message || null,
      workspace: input.workspace || 'partner_crm',
      entity_type: input.entityType || null,
      entity_id: input.entityId || null,
      action_url: input.actionUrl || null,
      is_read: false,
    };
    const rowWithDedupe = input.dedupeKey ? { ...baseRow, dedupe_key: input.dedupeKey } : baseRow;

    let { data, error } = await supabase
      .from('crm_notifications')
      .insert([rowWithDedupe])
      .select()
      .single();

    if (error && (error as any)?.code === '23505') {
      // Idempotent duplicate across tabs/devices — silently ignore!
      return null;
    }

    if (error && input.dedupeKey && isMissingSchemaError(error)) {
      const retry = await supabase
        .from('crm_notifications')
        .insert([baseRow])
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) return null;
    return mapCrmNotification(data);
  } catch {
    return null;
  }
}

export interface CreateSmartTaskInput {
  title: string;
  description: string;
  priority: SmartTaskPriority;
  category: SmartTaskCategory;
  workspace: SmartTaskWorkspace;
  dueDateIso: string;
  assignedToUserId: string | null;
  assignedToName: string;
  assignedToRole: string;
  createdByUserId: string | null;
  createdByName: string;
  customerId?: string | null;
  customerName?: string | null;
  leadId?: string | null;
  entityName?: string | null;
}

export async function createSmartTask(input: CreateSmartTaskInput): Promise<SmartTask> {
  const fullPayload = {
    title: input.title.trim() || null,
    task: input.description.trim() || input.title.trim(),
    priority: input.priority,
    category: input.category,
    workspace: input.workspace,
    due_date: input.dueDateIso,
    completed: false,
    assigned_to_user_id: input.assignedToUserId || null,
    assigned_to_name: input.assignedToName || null,
    assigned_to_role: input.assignedToRole || null,
    created_by_user_id: input.createdByUserId || null,
    created_by_name: input.createdByName || null,
    customer_id: input.customerId || null,
    customer_name: input.customerName || input.entityName || null,
    lead_id: input.leadId || null,
    entity_name: input.entityName || input.customerName || null,
  };

  let { data, error } = await supabase.from('tasks').insert([fullPayload]).select().single();

  if (error && isMissingSchemaError(error)) {
    // Graceful fallback before Phase 9A SQL migration is executed
    const legacyPayload = {
      customer_id: input.customerId || null,
      customer_name: input.customerName || input.entityName || 'Internal Task',
      task: input.title.trim() ? `${input.title.trim()} — ${input.description.trim()}` : input.description.trim(),
      due_date: input.dueDateIso,
      completed: false,
    };
    const retry = await supabase.from('tasks').insert([legacyPayload]).select().single();
    data = retry.data;
    error = retry.error;
  }

  if (error) throw error;
  const saved = mapSmartTask(data);

  void logCrmActivity({
    userId: input.createdByUserId,
    userName: input.createdByName,
    workspace: input.workspace === 'leads_acquisition' ? 'leads_acquisition' : 'tasks',
    actionType: 'task_created',
    entityType: saved.customerId ? 'customer' : saved.leadId ? 'lead' : 'task',
    entityId: saved.customerId || saved.leadId || saved.id,
    entityName: saved.entityName || saved.title || 'Task',
    outcome: saved.priority,
    summaryText: saved.title || saved.task.slice(0, 120),
    metadata: { scheduled_for: saved.dueDate },
  });

  // Instant live push notification when delegated to another user
  if (
    input.assignedToUserId &&
    input.createdByUserId &&
    input.assignedToUserId !== input.createdByUserId
  ) {
    const actionUrl = saved.customerId
      ? `/call-mode?customerId=${saved.customerId}`
      : saved.leadId
        ? `/leads/call-mode?leadId=${saved.leadId}`
        : input.workspace === 'leads_acquisition'
          ? `/leads/tasks?taskId=${saved.id}`
          : `/tasks?taskId=${saved.id}`;

    void insertCrmNotification({
      recipientUserId: input.assignedToUserId,
      senderUserId: input.createdByUserId,
      senderName: input.createdByName,
      type: 'task_assigned',
      priority: input.priority,
      title: `New task from ${input.createdByName}: ${saved.title || saved.task.slice(0, 60)}`,
      message: `${saved.entityName ? `${saved.entityName} · ` : ''}${saved.task.slice(0, 140)}`,
      workspace: input.workspace,
      entityType: saved.customerId ? 'customer' : saved.leadId ? 'lead' : 'task',
      entityId: saved.customerId || saved.leadId || saved.id,
      actionUrl,
      dedupeKey: `task_assigned:${saved.id}:${input.assignedToUserId}`,
    });
  }

  return saved;
}

export async function updateSmartTask(
  taskId: string,
  patch: Partial<CreateSmartTaskInput>,
  previousAssigneeId?: string | null,
): Promise<SmartTask> {
  const dbPatch: Record<string, any> = {};
  if (patch.title !== undefined) dbPatch.title = patch.title.trim() || null;
  if (patch.description !== undefined) dbPatch.task = patch.description.trim();
  if (patch.priority !== undefined) dbPatch.priority = patch.priority;
  if (patch.category !== undefined) dbPatch.category = patch.category;
  if (patch.workspace !== undefined) dbPatch.workspace = patch.workspace;
  if (patch.dueDateIso !== undefined) dbPatch.due_date = patch.dueDateIso;
  if (patch.assignedToUserId !== undefined) dbPatch.assigned_to_user_id = patch.assignedToUserId;
  if (patch.assignedToName !== undefined) dbPatch.assigned_to_name = patch.assignedToName;
  if (patch.assignedToRole !== undefined) dbPatch.assigned_to_role = patch.assignedToRole;
  if (patch.customerId !== undefined) dbPatch.customer_id = patch.customerId || null;
  if (patch.customerName !== undefined) dbPatch.customer_name = patch.customerName || null;
  if (patch.leadId !== undefined) dbPatch.lead_id = patch.leadId || null;
  if (patch.entityName !== undefined) dbPatch.entity_name = patch.entityName || null;

  let { data, error } = await supabase.from('tasks').update(dbPatch).eq('id', taskId).select().single();
  if (error && isMissingSchemaError(error)) {
    const legacyPatch: Record<string, any> = {};
    if (patch.description !== undefined) legacyPatch.task = patch.description.trim();
    if (patch.dueDateIso !== undefined) legacyPatch.due_date = patch.dueDateIso;
    if (patch.customerId !== undefined) legacyPatch.customer_id = patch.customerId || null;
    if (patch.customerName !== undefined) legacyPatch.customer_name = patch.customerName || null;
    const retry = await supabase.from('tasks').update(legacyPatch).eq('id', taskId).select().single();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  const saved = mapSmartTask(data);

  // Notify newly reassigned executive if changed
  if (
    patch.assignedToUserId &&
    patch.assignedToUserId !== previousAssigneeId &&
    patch.assignedToUserId !== patch.createdByUserId
  ) {
    void insertCrmNotification({
      recipientUserId: patch.assignedToUserId,
      senderUserId: patch.createdByUserId || null,
      senderName: patch.createdByName || 'Team',
      type: 'task_assigned',
      priority: saved.priority,
      title: `Task assigned to you: ${saved.title || saved.task.slice(0, 60)}`,
      message: `${saved.entityName ? `${saved.entityName} · ` : ''}${saved.task.slice(0, 140)}`,
      workspace: saved.workspace,
      entityType: saved.customerId ? 'customer' : saved.leadId ? 'lead' : 'task',
      entityId: saved.customerId || saved.leadId || saved.id,
      actionUrl: saved.customerId
        ? `/call-mode?customerId=${saved.customerId}`
        : saved.leadId
          ? `/leads/call-mode?leadId=${saved.leadId}`
          : saved.workspace === 'leads_acquisition'
            ? `/leads/tasks?taskId=${saved.id}`
            : `/tasks?taskId=${saved.id}`,
      dedupeKey: `task_reassign:${saved.id}:${patch.assignedToUserId}`,
    });
  }

  return saved;
}

export async function completeSmartTask(params: {
  task: SmartTask;
  completedByUserId: string | null;
  completedByName: string;
  completionNote?: string;
}): Promise<SmartTask> {
  const nowIso = new Date().toISOString();
  let { data, error } = await supabase
    .from('tasks')
    .update({
      completed: true,
      completed_at: nowIso,
      completed_by_user_id: params.completedByUserId,
      completion_note: params.completionNote?.trim() || null,
    })
    .eq('id', params.task.id)
    .select()
    .single();

  if (error && isMissingSchemaError(error)) {
    const retry = await supabase
      .from('tasks')
      .update({ completed: true })
      .eq('id', params.task.id)
      .select()
      .single();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  const updated = mapSmartTask(data);

  void logCrmActivity({
    userId: params.completedByUserId,
    userName: params.completedByName,
    workspace: params.task.workspace === 'leads_acquisition' ? 'leads_acquisition' : 'tasks',
    actionType: 'task_completed',
    entityType: params.task.customerId ? 'customer' : params.task.leadId ? 'lead' : 'task',
    entityId: params.task.customerId || params.task.leadId || params.task.id,
    entityName: params.task.entityName || params.task.title || 'Task',
    outcome: 'Completed',
    summaryText: params.completionNote?.trim() || params.task.title || params.task.task.slice(0, 120),
  });

  // Live completion push back to delegator
  if (
    params.task.createdByUserId &&
    params.task.createdByUserId !== params.completedByUserId
  ) {
    void insertCrmNotification({
      recipientUserId: params.task.createdByUserId,
      senderUserId: params.completedByUserId,
      senderName: params.completedByName,
      type: 'task_completed',
      priority: 'Medium',
      title: `Completed by ${params.completedByName}: ${params.task.title || params.task.task.slice(0, 50)}`,
      message: params.completionNote?.trim() || params.task.entityName || 'Marked done.',
      workspace: params.task.workspace,
      entityType: 'task',
      entityId: params.task.id,
      actionUrl:
        params.task.workspace === 'leads_acquisition'
          ? `/leads/tasks?tab=allocated&taskId=${params.task.id}`
          : `/tasks?tab=allocated&taskId=${params.task.id}`,
      dedupeKey: `task_completed:${params.task.id}:${params.task.createdByUserId}`,
    });
  }

  return updated;
}

export async function reopenSmartTask(taskId: string): Promise<SmartTask> {
  let { data, error } = await supabase
    .from('tasks')
    .update({
      completed: false,
      completed_at: null,
      completed_by_user_id: null,
    })
    .eq('id', taskId)
    .select()
    .single();
  if (error && isMissingSchemaError(error)) {
    const retry = await supabase.from('tasks').update({ completed: false }).eq('id', taskId).select().single();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return mapSmartTask(data);
}

export async function deleteSmartTask(taskId: string): Promise<void> {
  const { error } = await supabase.from('tasks').delete().eq('id', taskId);
  if (error) throw error;
}

export async function sendTaskNudgeNotification(params: {
  task: SmartTask;
  senderUserId: string | null;
  senderName: string;
}): Promise<boolean> {
  if (!params.task.assignedToUserId) return false;
  const nowIso = new Date().toISOString();
  try {
    await supabase
      .from('tasks')
      .update({ reminder_notified_at: nowIso })
      .eq('id', params.task.id);
  } catch {
    // Non-blocking
  }
  const inserted = await insertCrmNotification({
    recipientUserId: params.task.assignedToUserId,
    senderUserId: params.senderUserId,
    senderName: params.senderName,
    type: 'task_nudge',
    priority: params.task.priority === 'Low' ? 'High' : params.task.priority,
    title: `Reminder from ${params.senderName}: ${params.task.title || params.task.task.slice(0, 50)}`,
    message: `Please update status${params.task.entityName ? ` for ${params.task.entityName}` : ''}.`,
    workspace: params.task.workspace,
    entityType: params.task.customerId ? 'customer' : params.task.leadId ? 'lead' : 'task',
    entityId: params.task.customerId || params.task.leadId || params.task.id,
    actionUrl: params.task.customerId
      ? `/call-mode?customerId=${params.task.customerId}`
      : params.task.leadId
        ? `/leads/call-mode?leadId=${params.task.leadId}`
        : params.task.workspace === 'leads_acquisition'
          ? `/leads/tasks?taskId=${params.task.id}`
          : `/tasks?taskId=${params.task.id}`,
    dedupeKey: `task_nudge:${params.task.id}:${Math.floor(Date.now() / 60_000)}`,
  });
  return Boolean(inserted);
}

export async function fetchMyCrmNotifications(userId: string): Promise<CrmNotification[]> {
  if (!isSupabaseConfigured || !userId) return [];
  const { data, error } = await supabase
    .from('crm_notifications')
    .select('*')
    .eq('recipient_user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) {
    if (isMissingSchemaError(error)) return [];
    throw error;
  }
  return (data || []).map(mapCrmNotification);
}

export async function markNotificationReadInDb(notificationId: string): Promise<void> {
  if (!notificationId) return;
  try {
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('crm_notifications')
      .update({ is_read: true, read_at: nowIso, acknowledged_at: nowIso })
      .eq('id', notificationId);
    if (error && isMissingSchemaError(error)) {
      await supabase
        .from('crm_notifications')
        .update({ is_read: true, read_at: nowIso })
        .eq('id', notificationId);
    }
  } catch {
    // Non-blocking
  }
}

export async function markEntityCallNotificationsHandledInDb(params: {
  recipientUserId: string;
  entityType: 'lead' | 'customer' | 'task';
  entityId: string;
  snoozedUntilIso?: string | null;
}): Promise<void> {
  if (!isSupabaseConfigured || !params.recipientUserId || !params.entityId) return;
  try {
    const nowIso = new Date().toISOString();
    const patch: Record<string, any> = {
      is_read: true,
      read_at: nowIso,
      acknowledged_at: nowIso,
    };
    if (params.snoozedUntilIso !== undefined) {
      patch.snoozed_until = params.snoozedUntilIso;
    }
    const { error } = await supabase
      .from('crm_notifications')
      .update(patch)
      .eq('recipient_user_id', params.recipientUserId)
      .eq('type', 'scheduled_call_due')
      .eq('entity_type', params.entityType)
      .eq('entity_id', params.entityId)
      .eq('is_read', false);
    if (error && isMissingSchemaError(error)) {
      await supabase
        .from('crm_notifications')
        .update({ is_read: true, read_at: nowIso })
        .eq('recipient_user_id', params.recipientUserId)
        .eq('type', 'scheduled_call_due')
        .eq('entity_type', params.entityType)
        .eq('entity_id', params.entityId)
        .eq('is_read', false);
    }
  } catch {
    // Non-blocking
  }
}

export async function stampTasksReminderNotified(taskIds: string[]): Promise<void> {
  const valid = Array.from(new Set(taskIds.filter(Boolean)));
  if (!isSupabaseConfigured || valid.length === 0) return;
  try {
    const nowIso = new Date().toISOString();
    await supabase
      .from('tasks')
      .update({ reminder_notified_at: nowIso })
      .in('id', valid);
  } catch {
    // Non-blocking
  }
}

/**
 * Atomically close all prior open Scheduled Callback tasks for a lead or customer
 * so saving a call or rescheduling never leaves zombie duplicate reminders alive.
 */
export async function closeSupersededCallbackTasks(params: {
  entityType: 'lead' | 'customer';
  entityId: string;
  excludeTaskId?: string | null;
  completedByUserId: string | null;
  completedByName: string;
  reason?: string;
}): Promise<number> {
  if (!isSupabaseConfigured || !params.entityId) return 0;
  try {
    const fkCol = params.entityType === 'lead' ? 'lead_id' : 'customer_id';
    const { data: openRows, error } = await supabase
      .from('tasks')
      .select('id, category, title, task')
      .eq(fkCol, params.entityId)
      .eq('completed', false);
    if (error || !Array.isArray(openRows) || openRows.length === 0) return 0;

    const toClose = openRows
      .filter((r: any) => r.id !== params.excludeTaskId)
      .filter((r: any) => {
        const cat = String(r.category || '').toLowerCase();
        const title = String(r.title || r.task || '').toLowerCase();
        return (
          cat === 'scheduled callback' ||
          title.startsWith('scheduled callback') ||
          title.startsWith('retry call') ||
          title.startsWith('callback busy') ||
          title.startsWith('re-attempt call') ||
          title.startsWith('follow-up call')
        );
      })
      .map((r: any) => r.id as string);

    if (toClose.length === 0) return 0;
    const nowIso = new Date().toISOString();
    const note = params.reason || `Completed / superseded by call logged by ${params.completedByName}`;
    let upd = await supabase
      .from('tasks')
      .update({
        completed: true,
        completed_at: nowIso,
        completed_by_user_id: params.completedByUserId,
        completion_note: note,
        reminder_notified_at: nowIso,
      })
      .in('id', toClose);

    if (upd.error && isMissingSchemaError(upd.error)) {
      upd = await supabase
        .from('tasks')
        .update({ completed: true })
        .in('id', toClose);
    }
    return upd.error ? 0 : toClose.length;
  } catch {
    return 0;
  }
}

/**
 * Keep ALL open callback tasks for a lead/customer synced when snoozing so tasks
 * and entity next_followup_at never drift apart and fire duplicate alarms.
 */
export async function syncAllOpenCallbackTasksDueDate(params: {
  entityType: 'lead' | 'customer' | 'task';
  entityId: string;
  taskIds?: string[];
  newDueDateIso: string;
  ownerId?: string | null;
}): Promise<void> {
  if (!isSupabaseConfigured || !params.newDueDateIso) return;
  try {
    const ids = new Set<string>((params.taskIds || []).filter(Boolean));
    if (params.entityType === 'task' && params.entityId) {
      ids.add(params.entityId);
    } else if (params.entityType === 'lead' || params.entityType === 'customer') {
      const fkCol = params.entityType === 'lead' ? 'lead_id' : 'customer_id';
      const { data } = await supabase
        .from('tasks')
        .select('id, category, title, task')
        .eq(fkCol, params.entityId)
        .eq('completed', false);
      if (Array.isArray(data)) {
        for (const r of data) {
          const cat = String((r as any).category || '').toLowerCase();
          const title = String((r as any).title || (r as any).task || '').toLowerCase();
          if (
            cat === 'scheduled callback' ||
            title.startsWith('scheduled callback') ||
            title.startsWith('retry call') ||
            title.startsWith('callback busy') ||
            title.startsWith('re-attempt call') ||
            ids.has((r as any).id)
          ) {
            ids.add((r as any).id);
          }
        }
      }
    }
    const targetIds = Array.from(ids);
    if (targetIds.length === 0) return;
    const patch: Record<string, any> = {
      due_date: params.newDueDateIso,
      reminder_notified_at: null,
    };
    if (params.ownerId) patch.assigned_to_user_id = params.ownerId;
    const { error } = await supabase.from('tasks').update(patch).in('id', targetIds);
    if (error && isMissingSchemaError(error)) {
      await supabase.from('tasks').update({ due_date: params.newDueDateIso }).in('id', targetIds);
    }
  } catch {
    // Non-blocking
  }
}

export async function markAllNotificationsReadInDb(
  userId: string,
  workspace?: SmartTaskWorkspace,
): Promise<void> {
  if (!userId) return;
  try {
    const nowIso = new Date().toISOString();
    let q = supabase
      .from('crm_notifications')
      .update({ is_read: true, read_at: nowIso, acknowledged_at: nowIso })
      .eq('recipient_user_id', userId)
      .eq('is_read', false);
    if (workspace) {
      q = q.in('workspace', [workspace, 'general']);
    }
    const { error } = await q;
    if (error && isMissingSchemaError(error)) {
      let fallback = supabase
        .from('crm_notifications')
        .update({ is_read: true, read_at: nowIso })
        .eq('recipient_user_id', userId)
        .eq('is_read', false);
      if (workspace) fallback = fallback.in('workspace', [workspace, 'general']);
      await fallback;
    }
  } catch {
    // Non-blocking
  }
}

export async function deleteNotificationInDb(notificationId: string): Promise<void> {
  if (!notificationId) return;
  try {
    await supabase.from('crm_notifications').delete().eq('id', notificationId);
  } catch {
    // Non-blocking
  }
}

export async function clearAllNotificationsInDb(
  userId: string,
  workspace?: SmartTaskWorkspace,
): Promise<void> {
  if (!userId) return;
  try {
    let q = supabase
      .from('crm_notifications')
      .delete()
      .eq('recipient_user_id', userId);
    if (workspace) {
      q = q.in('workspace', [workspace, 'general']);
    }
    await q;
  } catch {
    // Non-blocking
  }
}
