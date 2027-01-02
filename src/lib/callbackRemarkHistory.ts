import { parseActivityRemark, stripActivityPrefix } from './activityTelemetry';
import type { LeadActivity, Remark } from '../types';

export type CallbackHistoryTone = 'neutral' | 'emerald' | 'blue' | 'amber';

export interface CallbackHistoryItem {
  id: string;
  timestamp: string;
  channelLabel: string;
  outcomeLabel: string | null;
  outcomeTone: CallbackHistoryTone;
  author: string | null;
  body: string;
  isPinned: boolean;
  durationLabel: string | null;
}

const PARTNER_OUTCOME_LABELS: Record<string, { label: string; tone: CallbackHistoryTone }> = {
  Connected: { label: 'Connected', tone: 'blue' },
  PaymentPromised: { label: 'Payment Promised', tone: 'emerald' },
  OrderTaken: { label: 'Order Taken', tone: 'emerald' },
  QuoteSent: { label: 'Quote Sent', tone: 'blue' },
  NoAnswer: { label: 'No Answer', tone: 'amber' },
  Sent: { label: 'Sent', tone: 'neutral' },
};

const LEAD_ACTIVITY_LABELS: Record<string, string> = {
  'WhatsApp Pitch': 'WhatsApp',
  'Price List Shared': 'Price List',
  'Sample Kit Dispatched': 'Sample Kit',
  'Monopoly Reserved': 'Monopoly',
  'Stage Change': 'Stage',
  'Re-Inquiry Merged': 'Re-Inquiry',
  'Collateral Shared': 'Collateral',
  'Proforma Generated': 'Proforma',
};

function parseTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

export function formatCallDurationShort(seconds: number | null | undefined): string | null {
  const total = Math.floor(Number(seconds) || 0);
  if (total <= 0) return null;
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export function resolveLeadOutcomeTone(outcome: string | null | undefined): CallbackHistoryTone {
  const text = (outcome || '').toLowerCase();
  if (!text) return 'neutral';
  if (/(no answer|ringing|switched off|not reachable|busy|callback later|missed|lost|dead)/.test(text)) {
    return 'amber';
  }
  if (/(converted|order|won|interested|hot|ready|sample|kyc|agreed|payment|promised)/.test(text)) {
    return 'emerald';
  }
  if (/(quote|proforma|price list|follow|warm|brochure|collateral|sent|connected)/.test(text)) {
    return 'blue';
  }
  return 'neutral';
}

function cleanAuthorName(raw: string | null | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (/^(sales team|system|unknown)$/i.test(trimmed)) return null;
  return trimmed;
}

function dedupeById<T extends { id: string }>(lists: T[][]): T[] {
  const map = new Map<string, T>();
  for (const list of lists) {
    for (const item of list) {
      if (!item?.id) continue;
      if (!map.has(item.id)) {
        map.set(item.id, item);
      }
    }
  }
  return Array.from(map.values());
}

/**
 * Merges in-memory and freshly fetched Partner CRM remarks, dedupes by id,
 * sorts newest-first, and maps structured telemetry prefixes to clean items.
 */
export function buildCustomerRemarkHistory(params: {
  inMemoryRemarks: Remark[];
  fetchedRemarks: Remark[];
  customerId: string;
  pinnedRemarkIds?: string[] | null;
}): CallbackHistoryItem[] {
  const { inMemoryRemarks, fetchedRemarks, customerId, pinnedRemarkIds } = params;
  const pinnedSet = new Set((pinnedRemarkIds || []).filter(Boolean));

  const merged = dedupeById([
    fetchedRemarks.filter((r) => r.customerId === customerId),
    inMemoryRemarks.filter((r) => r.customerId === customerId),
  ]).sort((a, b) => parseTimeMs(b.timestamp) - parseTimeMs(a.timestamp));

  return merged.map((remark) => {
    const parsed = parseActivityRemark(remark);
    const cleanedBody = stripActivityPrefix(remark.remark || '').trim() || (remark.remark || '').trim() || '—';
    const outcomeMeta = parsed.outcome ? PARTNER_OUTCOME_LABELS[parsed.outcome] : undefined;
    const hideOutcome =
      parsed.outcome === 'Sent' && (parsed.channel === 'WhatsApp' || parsed.channel === 'Email');

    return {
      id: remark.id,
      timestamp: remark.timestamp,
      channelLabel: parsed.channel,
      outcomeLabel: hideOutcome ? null : outcomeMeta?.label || null,
      outcomeTone: outcomeMeta?.tone || 'neutral',
      author: cleanAuthorName(parsed.execName || remark.user),
      body: cleanedBody,
      isPinned: Boolean(remark.isPinned) || pinnedSet.has(remark.id),
      durationLabel: null,
    };
  });
}

/**
 * Merges in-memory and freshly fetched Growth Lead activities, dedupes by id,
 * sorts newest-first, and normalizes labels for compact display.
 */
export function buildLeadRemarkHistory(params: {
  inMemoryActivities: LeadActivity[];
  fetchedActivities: LeadActivity[];
  leadId: string;
}): CallbackHistoryItem[] {
  const { inMemoryActivities, fetchedActivities, leadId } = params;

  const merged = dedupeById([
    fetchedActivities.filter((a) => a.leadId === leadId),
    inMemoryActivities.filter((a) => a.leadId === leadId),
  ]).sort((a, b) => parseTimeMs(b.createdAt) - parseTimeMs(a.createdAt));

  return merged.map((act) => {
    const channelLabel = LEAD_ACTIVITY_LABELS[act.activityType] || act.activityType || 'Note';
    const rawNotes = (act.notes || '').trim();
    const cleanedNotes = rawNotes ? stripActivityPrefix(rawNotes).trim() : '';
    const outcomeText = (act.outcome || '').trim();
    const body = cleanedNotes || outcomeText || act.activityType || '—';
    const showOutcomeBadge =
      Boolean(outcomeText) &&
      outcomeText.toLowerCase() !== channelLabel.toLowerCase() &&
      outcomeText.toLowerCase() !== body.toLowerCase();

    return {
      id: act.id,
      timestamp: act.createdAt,
      channelLabel,
      outcomeLabel: showOutcomeBadge ? outcomeText : null,
      outcomeTone: showOutcomeBadge ? resolveLeadOutcomeTone(outcomeText) : 'neutral',
      author: cleanAuthorName(act.performedBy),
      body,
      isPinned: false,
      durationLabel: formatCallDurationShort(act.durationSeconds),
    };
  });
}
