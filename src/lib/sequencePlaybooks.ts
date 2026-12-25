import type {
  AcquisitionSequence,
  AcquisitionSequenceStep,
  Lead,
  LeadActivity,
  LeadSampleDispatch,
} from '../types';

export interface SequenceStarterPlaybook {
  id: string;
  name: string;
  targetProfile: string;
  tagline: string;
  bestFor: string;
  steps: AcquisitionSequenceStep[];
}

/**
 * 3 ready-to-launch Indian PCD Pharma conversion playbooks.
 * Strictly uses Rate & MRP (zero PTS/PTR labels).
 */
export const PCD_STARTER_PLAYBOOKS: SequenceStarterPlaybook[] = [
  {
    id: 'hot-meta-5d',
    name: 'Hot Meta / Website Inquiry (5-Day)',
    targetProfile: 'Wholesale Medical',
    tagline: 'Speed-to-lead blitz turning fresh ad inquiries into locked monopoly partners.',
    bestFor: 'Facebook Ads, Instagram Ads & IndiaMART leads',
    steps: [
      {
        step: 1,
        day: 0,
        channel: 'Call',
        title: 'Speed-to-Lead Qualification Call',
        goal: 'Confirm district availability, DL status (20B/21B), and priority therapeutic segments.',
      },
      {
        step: 2,
        day: 0,
        channel: 'WhatsApp',
        title: 'Send Rate & MRP Sheet + Monopoly Offer',
        goal: 'Share curated Rate & MRP sheet, active 10+1 schemes, and WHO-GMP credentials.',
      },
      {
        step: 3,
        day: 2,
        channel: 'Sample Kit',
        title: 'Dispatch Visual Aid + Sample Kit',
        goal: 'Courier starter visual aid & physical sample box with tracking AWB shared on WhatsApp.',
      },
      {
        step: 4,
        day: 4,
        channel: 'Proforma',
        title: 'Share Opening Order Proforma',
        goal: 'Prepare tailored opening indent Proforma with agreed Rate, MRP, and GST split.',
      },
      {
        step: 5,
        day: 5,
        channel: 'Call',
        title: 'Closing Call & 72h Monopoly Soft-Lock',
        goal: 'Confirm first payment / RTGS and reserve district monopoly rights.',
      },
    ],
  },
  {
    id: 'no-answer-4d',
    name: 'No-Answer Recovery (4-Day)',
    targetProfile: 'All Profiles',
    tagline: 'Respectful multi-channel follow-up that rescues unanswered ad leads.',
    bestFor: 'Leads with 1–2 unanswered / busy call attempts',
    steps: [
      {
        step: 1,
        day: 0,
        channel: 'Call',
        title: 'Retry Call (Alternate Hour)',
        goal: 'Re-attempt call during prime chemist hours (11 AM or 5 PM IST).',
      },
      {
        step: 2,
        day: 1,
        channel: 'WhatsApp',
        title: 'Missed-You Intro + Company Profile',
        goal: 'Send crisp WhatsApp note offering a callback slot + district availability check.',
      },
      {
        step: 3,
        day: 2,
        channel: 'Call',
        title: 'Evening Callback Check-In',
        goal: 'Quick 2-minute check on whether they still want PCD franchise details.',
      },
      {
        step: 4,
        day: 4,
        channel: 'WhatsApp',
        title: 'Final Keep-District-Open Ping',
        goal: 'Polite closing check before releasing territory inquiry priority.',
      },
    ],
  },
  {
    id: 'sample-to-order-7d',
    name: 'Sample Delivered → First Order (7-Day)',
    targetProfile: 'PCD Distributor',
    tagline: 'Converts physical sample kit recipients into billed opening orders.',
    bestFor: 'Prospects with sample kits dispatched or delivered',
    steps: [
      {
        step: 1,
        day: 0,
        channel: 'Call',
        title: 'Confirm Sample Kit Receipt & Feedback',
        goal: 'Verify packaging quality, visual aid impression, and doctor feedback.',
      },
      {
        step: 2,
        day: 2,
        channel: 'WhatsApp',
        title: 'Share Priority Rate & MRP + Launch Schemes',
        goal: 'Highlight fast-moving SKUs and current Rate & MRP slabs.',
      },
      {
        step: 3,
        day: 4,
        channel: 'Proforma',
        title: 'Send Tailored Opening Order Proforma',
        goal: 'Send ready-to-confirm Proforma with GST & transport estimate.',
      },
      {
        step: 4,
        day: 7,
        channel: 'Call',
        title: 'Finalize Opening Order & Dispatch',
        goal: 'Close opening indent and confirm VRL/TCI dispatch date.',
      },
    ],
  },
];

export interface SequenceStats {
  enrolledCount: number;
  activeCount: number;
  dueTodayCount: number;
  connectedPct: number;
  sampleSentCount: number;
  convertedCount: number;
  totalPipelineValue: number;
  avgDaysToConvert: number | null;
}

export function isSequenceActiveLead(lead: Lead): boolean {
  return lead.stage !== 'Lost' && lead.stage !== 'Converted' && !lead.doNotDisturb;
}

export function isLeadStepDueToday(lead: Lead): boolean {
  if (!isSequenceActiveLead(lead) || !lead.sequenceId) return false;
  if (!lead.nextFollowupAt) return true;
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const ts = new Date(lead.nextFollowupAt).getTime();
  return Number.isNaN(ts) || ts <= endOfToday.getTime();
}

export function computeSequenceStats(
  seq: AcquisitionSequence,
  leads: Lead[],
  activities: LeadActivity[],
  samples: LeadSampleDispatch[],
): SequenceStats {
  const enrolled = leads.filter((l) => l.sequenceId === seq.id);
  const active = enrolled.filter(isSequenceActiveLead);
  const enrolledIds = new Set(enrolled.map((l) => l.id));

  const callActs = activities.filter((a) => enrolledIds.has(a.leadId) && a.activityType === 'Call');
  const connectedCalls = callActs.filter((a) => a.isConnected).length;
  const connectedPct =
    callActs.length > 0
      ? Math.round((connectedCalls / callActs.length) * 100)
      : enrolled.length > 0
        ? Math.round(
            (enrolled.filter((l) => (l.callsConnected || 0) > 0).length / enrolled.length) * 100,
          )
        : 0;

  const sampleLeadIds = new Set(samples.filter((s) => enrolledIds.has(s.leadId)).map((s) => s.leadId));
  const converted = enrolled.filter((l) => l.stage === 'Converted');
  const totalPipelineValue = enrolled
    .filter((l) => l.stage !== 'Lost')
    .reduce((sum, l) => sum + (Number(l.expectedFirstOrderValue) || 0), 0);

  let avgDaysToConvert: number | null = null;
  if (converted.length > 0) {
    const daysSum = converted.reduce((sum, l) => {
      const start = new Date(l.createdAt).getTime();
      const end = new Date(l.convertedAt || l.updatedAt).getTime();
      if (Number.isNaN(start) || Number.isNaN(end) || end < start) return sum;
      return sum + (end - start) / 86_400_000;
    }, 0);
    avgDaysToConvert = Math.max(1, Math.round(daysSum / converted.length));
  }

  return {
    enrolledCount: enrolled.length,
    activeCount: active.length,
    dueTodayCount: active.filter(isLeadStepDueToday).length,
    connectedPct,
    sampleSentCount: sampleLeadIds.size,
    convertedCount: converted.length,
    totalPipelineValue,
    avgDaysToConvert,
  };
}

/**
 * Compute exact IST-friendly follow-up ISO timestamp when advancing to the next step.
 * - Same day offset -> +2 hours from now
 * - Future day offset -> 11:00 AM local business calling hour
 */
export function computeNextStepFollowupIso(
  currentStepDay: number,
  nextStepDay: number,
): string {
  const deltaDays = Math.max(0, nextStepDay - currentStepDay);
  const dt = new Date();
  if (deltaDays === 0) {
    dt.setTime(dt.getTime() + 2 * 60 * 60_000);
    dt.setSeconds(0, 0);
    return dt.toISOString();
  }
  dt.setDate(dt.getDate() + deltaDays);
  dt.setHours(11, 0, 0, 0);
  return dt.toISOString();
}

export function buildSequenceWhatsAppText(
  lead: Lead,
  step: AcquisitionSequenceStep,
  execName?: string,
): string {
  const person = lead.contactPerson && lead.contactPerson !== 'Proprietor' ? `${lead.contactPerson} ji` : 'ji';
  const territory =
    lead.district && lead.state
      ? `${lead.district}, ${lead.state}`
      : lead.rawLocationHint || 'your district';
  const titleLower = step.title.toLowerCase();
  const sender = execName || lead.assignedTo || 'Madrosc Pharma Team';

  if (titleLower.includes('missed') || titleLower.includes('final') || titleLower.includes('keep')) {
    return `Namaste ${person} (${lead.firmName}),\n\nThis is ${sender} from *Madrosc Pharma*. We tried calling regarding your PCD Pharma Franchise inquiry for *${territory}*.\n\nPlease let us know a convenient time today or reply *YES* to receive our latest *Rate & MRP* list and district availability status.`;
  }

  return `Namaste ${person} (${lead.firmName}),\n\nThis is ${sender} from *Madrosc Pharma*. Following up on *${step.title}* for *${territory}*.\n\nSharing our WHO-GMP PCD range highlights (*Rate & MRP*, 10+1 / 10+2 active schemes, visual aid & monopoly support). Let us know your priority therapeutic segments so we can send the exact Rate & MRP sheet or sample kit!\n\n— ${sender}, Madrosc Pharma`;
}
