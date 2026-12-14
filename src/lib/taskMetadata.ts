import type { Task, TaskPriority, TaskType } from '../types';

export const PCD_TASK_TYPES: TaskType[] = [
  'Payment Collection',
  'Repeat Order Call',
  'Sample/Visual Aid Dispatch',
  'DL 20B/21B Renewal',
  'Monopoly Target Review',
];

export const PCD_TASK_PRIORITIES: TaskPriority[] = ['High', 'Medium', 'Low'];

const ENCODED_PREFIX_RE = /^\[([^|\]]+)\|([^|\]]+)\|([^\]]*)\]\s*(.*)$/;

export interface ParsedTaskMeta {
  title: string;
  taskType: TaskType;
  priority: TaskPriority;
  assignedExecutive: string;
}

function normalizeTaskType(raw?: string | null): TaskType {
  const lower = (raw || '').trim().toLowerCase();
  const matched = PCD_TASK_TYPES.find((t) => t.toLowerCase() === lower);
  if (matched) return matched;
  if (lower.includes('payment') || lower.includes('utr') || lower.includes('collect')) {
    return 'Payment Collection';
  }
  if (lower.includes('dl') || lower.includes('license') || lower.includes('20b') || lower.includes('21b')) {
    return 'DL 20B/21B Renewal';
  }
  if (lower.includes('sample') || lower.includes('visual')) {
    return 'Sample/Visual Aid Dispatch';
  }
  if (lower.includes('monopoly') || lower.includes('target')) {
    return 'Monopoly Target Review';
  }
  if (lower.includes('repeat') || lower.includes('order') || lower.includes('call')) {
    return 'Repeat Order Call';
  }
  return 'General Follow-Up';
}

function normalizePriority(raw?: string | null): TaskPriority {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'high') return 'High';
  if (lower === 'low') return 'Low';
  return 'Medium';
}

export function encodeTaskPayload(params: {
  title: string;
  taskType: TaskType;
  priority: TaskPriority;
  assignedExecutive?: string;
}): string {
  const cleanTitle = params.title.trim();
  const exec = (params.assignedExecutive || '').trim();
  return `[${params.taskType}|${params.priority}|${exec}] ${cleanTitle}`;
}

export function parseTaskMetadata(task: Pick<Task, 'task' | 'taskType' | 'priority' | 'assignedExecutive'>): ParsedTaskMeta {
  const rawText = (task.task || '').trim();
  const match = ENCODED_PREFIX_RE.exec(rawText);

  if (match) {
    return {
      taskType: task.taskType || normalizeTaskType(match[1]),
      priority: task.priority || normalizePriority(match[2]),
      assignedExecutive: task.assignedExecutive || match[3].trim(),
      title: match[4].trim() || rawText,
    };
  }

  return {
    taskType: task.taskType || normalizeTaskType(rawText),
    priority: task.priority || 'Medium',
    assignedExecutive: task.assignedExecutive || '',
    title: rawText,
  };
}
