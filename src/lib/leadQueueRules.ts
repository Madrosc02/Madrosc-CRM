import type {
  Lead,
  LeadActivity,
  LeadProformaInvoice,
  LeadSampleDispatch,
  RateApprovalRequest,
} from '../types';

export type NewLeadsWindowId = 'today' | '48h' | '7d' | 'all';

const UNTOUCHED_ENTRY_STAGES = new Set(['', 'new', 'fresh', 'untouched']);

export function isSystemLeadCreationActivity(activity: LeadActivity): boolean {
  if (!activity) return false;
  if (activity.activityType === 'Note') {
    const outcome = (activity.outcome || '').trim().toLowerCase();
    const notes = (activity.notes || '').trim().toLowerCase();
    if (outcome === 'lead created' || outcome === 'bulk imported' || outcome === 'imported') {
      return true;
    }
    if (
      notes.startsWith('captured from ') ||
      notes.startsWith('bulk imported from ') ||
      notes.startsWith('lead created')
    ) {
      return true;
    }
  }
  return false;
}

export function isAutoSlaFollowup(lead: Lead): boolean {
  if (!lead.nextFollowupAt || !lead.createdAt) return false;
  const followMs = new Date(lead.nextFollowupAt).getTime();
  const createdMs = new Date(lead.createdAt).getTime();
  if (Number.isNaN(followMs) || Number.isNaN(createdMs)) return false;
  const delta = followMs - createdMs;
  // Auto-assigned initial SLA in createLeadInDb / bulkCreateLeadsInDb is createdAt + 15m
  return delta >= 0 && delta <= 25 * 60_000;
}

export function hasManualScheduledFollowup(lead: Lead): boolean {
  if (!lead.nextFollowupAt) return false;
  const ts = new Date(lead.nextFollowupAt).getTime();
  if (Number.isNaN(ts)) return false;
  return !isAutoSlaFollowup(lead);
}

export function isUntouchedEntryStage(stage?: string | null): boolean {
  return UNTOUCHED_ENTRY_STAGES.has((stage || '').trim().toLowerCase());
}

/**
 * Returns the set of lead IDs that have ANY real recorded interaction across:
 * 1. Lead counters / timestamps (callAttempts > 0, firstContactedAt, lastCallDisposition)
 * 2. Real activity logs (calls, remarks, WhatsApp, price lists, notes — excluding system 'Lead Created')
 * 3. Non-deleted proforma invoices
 * 4. Sample kit dispatches
 * 5. Special rate / scheme approval requests
 */
export function buildTouchedLeadIds(params: {
  leads: Lead[];
  leadActivities: LeadActivity[];
  leadProformas?: LeadProformaInvoice[];
  sampleDispatches?: LeadSampleDispatch[];
  rateApprovals?: RateApprovalRequest[];
}): Set<string> {
  const touched = new Set<string>();

  for (const lead of params.leads) {
    if (
      (lead.callAttempts || 0) > 0 ||
      Boolean(lead.firstContactedAt) ||
      Boolean(lead.lastCallDisposition) ||
      Boolean(lead.monopolyReservedUntil)
    ) {
      touched.add(lead.id);
    }
  }

  for (const act of params.leadActivities) {
    if (!isSystemLeadCreationActivity(act)) {
      touched.add(act.leadId);
    }
  }

  if (params.leadProformas) {
    for (const pi of params.leadProformas) {
      if (pi.leadId && pi.status !== ('Deleted' as any)) {
        touched.add(pi.leadId);
      }
    }
  }

  if (params.sampleDispatches) {
    for (const sd of params.sampleDispatches) {
      if (sd.leadId) touched.add(sd.leadId);
    }
  }

  if (params.rateApprovals) {
    for (const ra of params.rateApprovals) {
      if (ra.leadId) touched.add(ra.leadId);
    }
  }

  return touched;
}

/**
 * STRICT New Uncalled qualification — ALL 4 MUST hold:
 * 1. Zero entries across real activities / proformas / samples / approvals
 * 2. callAttempts === 0, firstContactedAt null, lastCallDisposition null
 * 3. Entry stage strictly New / Fresh / Untouched / empty
 * 4. No manually scheduled callback/follow-up set yet
 */
export function isStrictNewUncalledLead(lead: Lead, touchedLeadIds: Set<string>): boolean {
  if (!isUntouchedEntryStage(lead.stage)) return false;
  if (touchedLeadIds.has(lead.id)) return false;
  if ((lead.callAttempts || 0) > 0) return false;
  if (lead.firstContactedAt || lead.lastCallDisposition) return false;
  if (hasManualScheduledFollowup(lead)) return false;
  return true;
}

export function isStrictScheduledLead(lead: Lead, touchedLeadIds: Set<string>): boolean {
  if (lead.stage === 'Converted' || lead.stage === 'Lost') return false;
  if (!lead.nextFollowupAt) return false;
  const ts = new Date(lead.nextFollowupAt).getTime();
  if (Number.isNaN(ts)) return false;
  // Exclude untouched zero-action leads that only have the auto-generated 15m intake SLA timestamp
  if (!touchedLeadIds.has(lead.id) && isAutoSlaFollowup(lead)) return false;
  return true;
}

export function matchesNewLeadsWindow(
  lead: Lead,
  windowId: NewLeadsWindowId,
  nowMs = Date.now(),
  startOfTodayMs?: number,
): boolean {
  if (windowId === 'all') return true;
  const ts = new Date(lead.createdAt).getTime();
  if (Number.isNaN(ts)) return false;
  const dayStart =
    startOfTodayMs ??
    (() => {
      const d = new Date(nowMs);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    })();
  if (windowId === 'today') return ts >= dayStart;
  if (windowId === '48h') return ts >= nowMs - 48 * 3_600_000;
  return ts >= nowMs - 7 * 86_400_000;
}
