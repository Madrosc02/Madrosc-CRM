import type { Lead } from '../types';

export const TRANSFER_REASONS = [
  'Territory / Load Rebalance',
  'Executive Leave / Unavailable',
  'Language / Regional Alignment',
  'Escalated Negotiation',
  'Managerial Reallocation',
  '7x Unresponsive Second-Opinion',
] as const;

export type TransferReasonOption = (typeof TRANSFER_REASONS)[number];

export interface LeadTransferActorContext {
  email?: string | null;
  displayName?: string | null;
  isSuperAdmin?: boolean;
  enterpriseRole?: string | null;
  canReassignOwn?: boolean;
  canTransferTeam?: boolean;
}

export interface TransferSelectionPartition {
  transferable: Lead[];
  skippedConverted: Lead[];
  skippedDead: Lead[];
  skippedAlreadyOwned: Lead[];
  skippedForbidden: Lead[];
}

export const PROTECTED_OWNER_EMAIL_LOWER = 'mirmehrajahmad31@gmail.com';

export function formatIstTimestamp(isoInput?: string | Date | null): string {
  const date = isoInput ? new Date(isoInput) : new Date();
  const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(validDate);
  return `${formatted.replace(/\s+/g, ' ').trim()} IST`;
}

export function formatTransferAuditRemarkIST(params: {
  fromExecutive: string;
  toExecutive: string;
  transferredBy: string;
  timestampIso?: string | null;
  reason?: string | null;
  handoverNote?: string | null;
}): string {
  const fromExec = (params.fromExecutive || '').trim() || 'Unassigned';
  const toExec = (params.toExecutive || '').trim() || 'Unassigned';
  const actor = (params.transferredBy || '').trim() || 'Team';
  const ist = formatIstTimestamp(params.timestampIso);
  const reason = (params.reason || '').trim() || 'Territory / Load Rebalance';
  const note = (params.handoverNote || '').trim();
  const base = `Lead transferred: ${fromExec} \u2192 ${toExec} | Transferred by: ${actor} | Time: ${ist} | Reason: ${reason}`;
  return note ? `${base} | Handover Note: ${note}` : base;
}

export function canActorTransferAnyTeamLead(actor: LeadTransferActorContext): boolean {
  const emailLower = String(actor.email || '').trim().toLowerCase();
  if (actor.isSuperAdmin || emailLower === PROTECTED_OWNER_EMAIL_LOWER) return true;
  if (actor.enterpriseRole === 'super_admin' || actor.enterpriseRole === 'sales_manager') return true;
  return Boolean(actor.canTransferTeam || actor.canReassignOwn);
}

export function canActorTransferLead(
  lead: Pick<Lead, 'stage' | 'assignedTo'>,
  actor: LeadTransferActorContext,
): { allowed: boolean; reason?: string } {
  if (lead.stage === 'Converted') {
    return {
      allowed: false,
      reason: 'Converted leads are already Partner CRM clients and cannot be transferred here.',
    };
  }
  const emailLower = String(actor.email || '').trim().toLowerCase();
  const isOwner = Boolean(actor.isSuperAdmin || emailLower === PROTECTED_OWNER_EMAIL_LOWER);
  const isManager = actor.enterpriseRole === 'super_admin' || actor.enterpriseRole === 'sales_manager';
  if (isOwner || isManager || actor.canTransferTeam || actor.canReassignOwn) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'Lead transfer authority is disabled for your account. Ask Owner to enable it in User Permissions.',
  };
}

export function partitionTransferSelection(params: {
  selectedLeads: Lead[];
  toExecutiveName: string;
  actor: LeadTransferActorContext;
  includeDead?: boolean;
}): TransferSelectionPartition {
  const targetClean = (params.toExecutiveName || '').trim().toLowerCase();
  const includeDead = Boolean(params.includeDead);

  const transferable: Lead[] = [];
  const skippedConverted: Lead[] = [];
  const skippedDead: Lead[] = [];
  const skippedAlreadyOwned: Lead[] = [];
  const skippedForbidden: Lead[] = [];

  for (const lead of params.selectedLeads) {
    if (lead.stage === 'Converted') {
      skippedConverted.push(lead);
      continue;
    }
    if (lead.stage === 'Lost' && !includeDead) {
      skippedDead.push(lead);
      continue;
    }
    const perm = canActorTransferLead(lead, params.actor);
    if (!perm.allowed) {
      skippedForbidden.push(lead);
      continue;
    }
    const currentExec = (lead.assignedTo || 'Unassigned').trim().toLowerCase();
    if (targetClean && currentExec === targetClean) {
      skippedAlreadyOwned.push(lead);
      continue;
    }
    transferable.push(lead);
  }

  return {
    transferable,
    skippedConverted,
    skippedDead,
    skippedAlreadyOwned,
    skippedForbidden,
  };
}
