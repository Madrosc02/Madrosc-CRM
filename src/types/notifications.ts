export type SmartTaskPriority = 'Urgent' | 'High' | 'Medium' | 'Low';

export type SmartTaskCategory =
  | 'Scheduled Callback'
  | 'Payment Follow-Up'
  | 'Order / Dispatch'
  | 'Proforma / Sample'
  | 'License / GSTIN'
  | 'Internal / Admin'
  | 'Follow-Up';

export type SmartTaskWorkspace = 'partner_crm' | 'leads_acquisition' | 'general';

export interface SmartTask {
  id: string;
  title: string | null;
  task: string; // full description (legacy-compatible)
  priority: SmartTaskPriority;
  category: SmartTaskCategory;
  workspace: SmartTaskWorkspace;
  dueDate: string; // ISO string
  completed: boolean;
  assignedToUserId: string | null;
  assignedToName: string | null;
  assignedToRole: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  customerId: string | null;
  customerName: string | null;
  leadId: string | null;
  entityName: string | null;
  completedAt: string | null;
  completedByUserId: string | null;
  completionNote: string | null;
  reminderNotifiedAt: string | null;
}

export interface TeamMember {
  userId: string;
  email: string;
  displayName: string;
  role: string;
  enterpriseRole: string;
  workspaceAccess: string;
  isActive: boolean;
  isManagement: boolean;
}

export type CrmNotificationType =
  | 'task_assigned'
  | 'task_completed'
  | 'task_nudge'
  | 'scheduled_call_due';

export interface CrmNotification {
  id: string;
  recipientUserId: string;
  senderUserId: string | null;
  senderName: string | null;
  type: CrmNotificationType;
  priority: SmartTaskPriority;
  title: string;
  message: string | null;
  workspace: SmartTaskWorkspace;
  entityType: 'task' | 'customer' | 'lead' | null;
  entityId: string | null;
  actionUrl: string | null;
  dedupeKey?: string | null;
  acknowledgedAt?: string | null;
  snoozedUntil?: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface SmartTaskModalPrefill {
  mode?: 'create' | 'edit';
  editingTask?: SmartTask | null;
  linkType?: 'customer' | 'lead' | 'internal';
  customerId?: string | null;
  customerName?: string | null;
  leadId?: string | null;
  leadName?: string | null;
  workspace?: SmartTaskWorkspace;
  title?: string;
  description?: string;
  category?: SmartTaskCategory;
  priority?: SmartTaskPriority;
  dueDateLocal?: string;
}
