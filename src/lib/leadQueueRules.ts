import type { Lead, LeadActivity, LeadProformaInvoice } from '../types';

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

/**
 * Returns the set of lead IDs that have at least one real remark, call log,
 * sample dispatch, proforma, rate approval, monopoly lock, or user note.
 */
export function buildTouchedLeadIds(params: {
  leads: Lead[];
  leadActivities: LeadActivity[];
  leadProformas?: LeadProformaInvoice[];
}): Set<string> {
  const touched = new Set<string>();

  for (const lead of params.leads) {
    if (
      (lead.callAttempts || 0) > 0 ||
      Boolean(lead.firstContactedAt) ||
      Boolean(lead.lastCallDisposition)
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
      if (pi.leadId) touched.add(pi.leadId);
    }
  }

  return touched;
}

export function isStrictNewUncalledLead(lead: Lead, touchedLeadIds: Set<string>): boolean {
  if (lead.stage === 'Converted' || lead.stage === 'Lost') return false;
  return !touchedLeadIds.has(lead.id);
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
