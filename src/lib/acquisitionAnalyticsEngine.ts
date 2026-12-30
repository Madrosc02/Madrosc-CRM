import {
  getSpeedToLeadMinutes,
  LEAD_STAGES,
  STAGE_PROBABILITY_WEIGHTS,
} from './leadsEngine';
import { getDeadReasonMeta, resolveDeadReasonFromLegacy } from './superAdminIntelligenceEngine';
import type {
  AcquisitionChannelSpend,
  AcquisitionRateApproval,
  AcquisitionTarget,
  Lead,
  LeadActivity,
  LeadProforma,
  LeadSampleDispatch,
  LeadSource,
  LeadStage,
} from '../types';

export type DateRangePreset = '7d' | '30d' | '90d' | 'all';

/**
 * Format duration in minutes into crisp human-readable IST style (e.g. "12m", "4h 15m", "1.8d").
 */
export function formatMinutesHuman(mins: number | null | undefined): string {
  if (mins === null || mins === undefined || !Number.isFinite(mins) || mins <= 0) return '—';
  const m = Math.round(mins);
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) {
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
  }
  const days = Math.round((m / 1440) * 10) / 10;
  return `${days}d`;
}

/**
 * Format INR currency concisely for Recharts Y-axes (e.g. "₹80L", "₹1.2Cr", "₹45K", "₹0").
 */
export function formatCompactInrAxis(value: number): string {
  const n = Number(value) || 0;
  if (n === 0) return '₹0';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(abs % 10_000_000 === 0 ? 0 : 1)}Cr`;
  if (abs >= 100_000) return `${sign}₹${(abs / 100_000).toFixed(abs % 100_000 === 0 ? 0 : 1)}L`;
  if (abs >= 1_000) return `${sign}₹${Math.round(abs / 1_000)}K`;
  return `${sign}₹${Math.round(abs)}`;
}

/**
 * True statistical median (fixes previous code which labeled mean as median!).
 */
export function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Math.round(sorted[mid]);
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * True percentile (e.g. P90).
 */
export function computePercentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

export function isBulkCsvSource(source: string | null | undefined): boolean {
  const s = (source || '').trim().toLowerCase();
  return s === 'bulk csv' || s === 'csv' || s === 'excel import';
}

export function getShortStageLabel(stage: LeadStage): string {
  if (stage === 'Price List / Sample Kit Sent') return 'Sample Sent';
  if (stage === 'Pitching & Negotiation') return 'Negotiation';
  if (stage === 'Monopoly Reserved') return 'Monopoly';
  return stage;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return new Date().toISOString().slice(0, 7);
  const dt = new Date(Number(match[1]), Number(match[2]) - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function filterLeadsByAnalyticsControls(params: {
  leads: Lead[];
  dateRange: DateRangePreset;
  execFilter: string;
  sourceFilter: string;
  includeBulkCsv: boolean;
  nowMs?: number;
}): Lead[] {
  const nowMs = params.nowMs ?? Date.now();
  const cutoffMs =
    params.dateRange === '7d'
      ? nowMs - 7 * 86_400_000
      : params.dateRange === '30d'
        ? nowMs - 30 * 86_400_000
        : params.dateRange === '90d'
          ? nowMs - 90 * 86_400_000
          : 0;

  return params.leads.filter((l) => {
    if (!params.includeBulkCsv && isBulkCsvSource(l.source)) return false;
    if (params.sourceFilter !== 'ALL' && l.source !== params.sourceFilter) return false;
    if (params.execFilter !== 'ALL') {
      const owner = (l.assignedTo || '').trim() || 'Unassigned';
      if (owner.toLowerCase() !== params.execFilter.toLowerCase()) return false;
    }
    if (cutoffMs > 0) {
      const ts = new Date(l.createdAt).getTime();
      if (Number.isNaN(ts) || ts < cutoffMs) return false;
    }
    return true;
  });
}

/**
 * Derive real active executives from leads, activities, and targets (fixes empty LEAD_EXECUTIVES!).
 */
export function deriveExecutiveNames(params: {
  leads: Lead[];
  leadActivities: LeadActivity[];
  targets?: AcquisitionTarget[];
}): string[] {
  const names = new Map<string, string>();
  const add = (raw?: string | null) => {
    const clean = (raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!names.has(key)) names.set(key, clean);
  };
  for (const l of params.leads) {
    add(l.assignedTo || 'Unassigned');
    if (l.convertedBy) add(l.convertedBy);
  }
  for (const a of params.leadActivities) {
    if (a.performedBy && a.performedBy.toLowerCase() !== 'system') add(a.performedBy);
  }
  for (const t of params.targets || []) {
    if (t.executiveName) add(t.executiveName);
  }
  return Array.from(names.values()).sort((a, b) => {
    if (a.toLowerCase() === 'unassigned') return 1;
    if (b.toLowerCase() === 'unassigned') return -1;
    return a.localeCompare(b);
  });
}

/**
 * Build latest activity timestamp per lead for accurate stale-deal detection.
 */
export function buildLatestActivityByLead(leadActivities: LeadActivity[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const a of leadActivities) {
    if (!a.leadId) continue;
    const ts = new Date(a.createdAt).getTime();
    if (Number.isNaN(ts)) continue;
    const prev = map.get(a.leadId) || 0;
    if (ts > prev) map.set(a.leadId, ts);
  }
  return map;
}

export function isLeadStale(
  lead: Lead,
  latestActivityMap: Map<string, number>,
  staleDays = 14,
  nowMs = Date.now(),
): boolean {
  if (lead.stage === 'Converted' || lead.stage === 'Lost') return false;
  const lastTouchMs =
    latestActivityMap.get(lead.id) ||
    (lead.firstContactedAt ? new Date(lead.firstContactedAt).getTime() : 0) ||
    new Date(lead.updatedAt || lead.createdAt).getTime();
  if (!lastTouchMs || Number.isNaN(lastTouchMs)) return false;
  return nowMs - lastTouchMs >= staleDays * 86_400_000;
}

export function computeVelocityMetrics(leads: Lead[]) {
  const speeds = leads.map((l) => getSpeedToLeadMinutes(l)).filter((m): m is number => m !== null);
  const inboundSpeeds = leads
    .filter((l) => !isBulkCsvSource(l.source))
    .map((l) => getSpeedToLeadMinutes(l))
    .filter((m): m is number => m !== null);

  const under15 = speeds.filter((m) => m <= 15).length;
  const inboundUnder15 = inboundSpeeds.filter((m) => m <= 15).length;

  const converted = leads.filter((l) => l.stage === 'Converted' && l.convertedAt);
  const cycleDays = converted
    .map((l) => {
      const diff = (new Date(l.convertedAt!).getTime() - new Date(l.createdAt).getTime()) / 86_400_000;
      return Number.isFinite(diff) ? Math.max(1, Math.round(diff)) : 0;
    })
    .filter((d) => d > 0);

  const activeLeads = leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost');
  const avgActiveAgeDays =
    activeLeads.length > 0
      ? Math.round(
          activeLeads.reduce(
            (s, l) => s + Math.max(0, (Date.now() - new Date(l.createdAt).getTime()) / 86_400_000),
            0,
          ) / activeLeads.length,
        )
      : 0;

  return {
    slaCompliancePct: speeds.length > 0 ? Math.round((under15 / speeds.length) * 100) : 0,
    inboundSlaPct:
      inboundSpeeds.length > 0 ? Math.round((inboundUnder15 / inboundSpeeds.length) * 100) : 0,
    contactedCount: speeds.length,
    inboundContactedCount: inboundSpeeds.length,
    medianSpeedMins: computeMedian(speeds),
    p90SpeedMins: computePercentile(speeds, 90),
    meanSpeedMins: speeds.length > 0 ? Math.round(speeds.reduce((a, b) => a + b, 0) / speeds.length) : 0,
    avgCycleDays: cycleDays.length > 0 ? Math.round(cycleDays.reduce((a, b) => a + b, 0) / cycleDays.length) : 0,
    avgActiveAgeDays,
    qualifiedPlusPct:
      leads.length > 0
        ? Math.round(
            (leads.filter((l) => l.stage !== 'New' && l.stage !== 'Lost').length / leads.length) * 100,
          )
        : 0,
    winRatePct:
      leads.filter((l) => l.stage === 'Converted' || l.stage === 'Lost').length > 0
        ? Math.round(
            (converted.length /
              leads.filter((l) => l.stage === 'Converted' || l.stage === 'Lost').length) *
              100,
          )
        : 0,
  };
}

/**
 * Compute cumulative funnel steps with real step-to-step conversion % and drop-off %.
 */
export function computeFunnelMetrics(leads: Lead[], latestActivityMap: Map<string, number>) {
  const orderedStages: LeadStage[] = [
    'New',
    'Qualified',
    'Price List / Sample Kit Sent',
    'Pitching & Negotiation',
    'Monopoly Reserved',
    'Converted',
  ];
  const stageRank = new Map<LeadStage, number>();
  orderedStages.forEach((s, idx) => stageRank.set(s, idx));

  const nonLost = leads.filter((l) => l.stage !== 'Lost');
  const rows = orderedStages.map((stage, idx) => {
    const exactList = leads.filter((l) => l.stage === stage);
    const reachedCount = nonLost.filter((l) => (stageRank.get(l.stage) ?? -1) >= idx).length;
    const prevReached =
      idx === 0
        ? nonLost.length
        : nonLost.filter((l) => (stageRank.get(l.stage) ?? -1) >= idx - 1).length;
    const value = exactList.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
    const avgReadiness =
      exactList.length > 0
        ? Math.round(exactList.reduce((s, l) => s + (l.readinessScore || 0), 0) / exactList.length)
        : 0;
    const staleCount = exactList.filter((l) => isLeadStale(l, latestActivityMap, 14)).length;

    return {
      stage,
      shortStage: getShortStageLabel(stage),
      count: exactList.length,
      reachedCount,
      stepConvPct: idx === 0 ? 100 : prevReached > 0 ? Math.round((reachedCount / prevReached) * 100) : 0,
      sharePct: leads.length > 0 ? Math.round((exactList.length / leads.length) * 100) : 0,
      value,
      avgReadiness,
      staleCount,
    };
  });

  const lostList = leads.filter((l) => l.stage === 'Lost');
  const barData = [
    ...rows,
    {
      stage: 'Lost' as LeadStage,
      shortStage: 'Lost',
      count: lostList.length,
      reachedCount: lostList.length,
      stepConvPct: 0,
      sharePct: leads.length > 0 ? Math.round((lostList.length / Math.max(1, leads.length)) * 100) : 0,
      value: lostList.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0),
      avgReadiness: 0,
      staleCount: 0,
    },
  ];

  return { funnelSteps: rows, barData };
}

/**
 * Active lead aging buckets (0-3d, 4-7d, 8-14d, 15-30d, 30d+) for bottleneck visibility.
 */
export function computeAgingBuckets(leads: Lead[], nowMs = Date.now()) {
  const buckets = [
    { label: '0–3d', count: 0, value: 0 },
    { label: '4–7d', count: 0, value: 0 },
    { label: '8–14d', count: 0, value: 0 },
    { label: '15–30d', count: 0, value: 0 },
    { label: '30d+', count: 0, value: 0 },
  ];
  for (const l of leads) {
    if (l.stage === 'Converted' || l.stage === 'Lost') continue;
    const days = Math.max(0, Math.floor((nowMs - new Date(l.createdAt).getTime()) / 86_400_000));
    const idx = days <= 3 ? 0 : days <= 7 ? 1 : days <= 14 ? 2 : days <= 30 ? 3 : 4;
    buckets[idx].count += 1;
    buckets[idx].value += l.expectedFirstOrderValue || 0;
  }
  return buckets;
}

/**
 * Weekly intake vs first-contacted trend (last 8 active weeks).
 */
export function computeWeeklyIntakeTrend(leads: Lead[], nowMs = Date.now()) {
  const weeks: { key: string; label: string; intake: number; contacted: number; converted: number }[] = [];
  for (let i = 7; i >= 0; i -= 1) {
    const startMs = nowMs - (i + 1) * 7 * 86_400_000;
    const endMs = nowMs - i * 7 * 86_400_000;
    const dt = new Date(endMs);
    const label = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    let intake = 0;
    let contacted = 0;
    let converted = 0;
    for (const l of leads) {
      const ts = new Date(l.createdAt).getTime();
      if (ts >= startMs && ts < endMs) {
        intake += 1;
        if (l.firstContactedAt || (l.callAttempts || 0) > 0) contacted += 1;
        if (l.stage === 'Converted') converted += 1;
      }
    }
    weeks.push({ key: `w${i}`, label, intake, contacted, converted });
  }
  return weeks;
}

/**
 * Accurate month-scoped Channel ROI & CAC (fixes bug that summed ALL months of spend!).
 */
export function computeChannelRoiRows(params: {
  leads: Lead[];
  channelSpend: AcquisitionChannelSpend[];
  availableSources: LeadSource[];
  monthKey: string;
  sampleDispatches: LeadSampleDispatch[];
  proformas: LeadProforma[];
}) {
  const spendMap = new Map<string, number>();
  for (const row of params.channelSpend) {
    if (row.monthKey !== params.monthKey) continue;
    spendMap.set(row.source, (spendMap.get(row.source) || 0) + (row.spendAmount || 0));
  }

  const sampledLeadIds = new Set(params.sampleDispatches.map((s) => s.leadId));
  const proformaLeadIds = new Set(
    params.proformas.filter((p) => p.leadId && !p.deletedAt).map((p) => p.leadId as string),
  );

  // Include any source present in leads even if missing from availableSources
  const sourceSet = new Set<string>([...params.availableSources]);
  for (const l of params.leads) {
    if (l.source) sourceSet.add(l.source);
  }

  return Array.from(sourceSet).map((src) => {
    const source = src as LeadSource;
    const list = params.leads.filter((l) => l.source === source);
    const qualified = list.filter((l) => l.stage !== 'New' && l.stage !== 'Lost').length;
    const sampled = list.filter((l) => sampledLeadIds.has(l.id)).length;
    const withProforma = list.filter((l) => proformaLeadIds.has(l.id)).length;
    const converted = list.filter((l) => l.stage === 'Converted');
    const convValue = converted.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
    const pipelineValue = list
      .filter((l) => l.stage !== 'Lost')
      .reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
    const spend = spendMap.get(source) ?? 0;
    const cpl = list.length > 0 && spend > 0 ? Math.round(spend / list.length) : 0;
    const cpql = qualified > 0 && spend > 0 ? Math.round(spend / qualified) : 0;
    const cac = converted.length > 0 && spend > 0 ? Math.round(spend / converted.length) : 0;
    const qualPct = list.length > 0 ? Math.round((qualified / list.length) * 100) : 0;
    const roiMultiple = spend > 0 && convValue > 0 ? Math.round((convValue / spend) * 10) / 10 : 0;

    return {
      source,
      leads: list.length,
      qualified,
      qualPct,
      sampled,
      withProforma,
      convertedCount: converted.length,
      spend,
      cpl,
      cpql,
      cac,
      convValue,
      pipelineValue,
      roiMultiple,
    };
  });
}

/**
 * Dynamic Executive Coaching Scorecard — pulls REAL executives (fixes blank LEAD_EXECUTIVES bug!).
 */
export function computeExecutiveCoachingRows(params: {
  leads: Lead[];
  leadActivities: LeadActivity[];
  proformas: LeadProforma[];
  sampleDispatches: LeadSampleDispatch[];
  targets?: AcquisitionTarget[];
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const todayIst = new Date(nowMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const execNames = deriveExecutiveNames({
    leads: params.leads,
    leadActivities: params.leadActivities,
    targets: params.targets,
  });
  const latestActivityMap = buildLatestActivityByLead(params.leadActivities);

  const proformaLeadIds = new Map<string, number>();
  for (const p of params.proformas) {
    if (!p.leadId || p.deletedAt) continue;
    proformaLeadIds.set(p.leadId, (proformaLeadIds.get(p.leadId) || 0) + 1);
  }
  const sampleLeadIds = new Set(params.sampleDispatches.map((d) => d.leadId));

  return execNames
    .map((exec) => {
      const execLower = exec.toLowerCase();
      const mine = params.leads.filter((l) => ((l.assignedTo || '').trim() || 'Unassigned').toLowerCase() === execLower);
      const mineIds = new Set(mine.map((l) => l.id));

      // Scope activity calls strictly to leads in current filter so Connect % matches Leads count!
      const actsCalls = params.leadActivities.filter(
        (a) =>
          a.activityType === 'Call' &&
          mineIds.has(a.leadId) &&
          ((a.performedBy || '').trim().toLowerCase() === execLower || !a.performedBy),
      );
      const callsToday = params.leadActivities.filter((a) => {
        if (a.activityType !== 'Call') return false;
        if ((a.performedBy || '').trim().toLowerCase() !== execLower) return false;
        const dt = new Date(a.createdAt);
        if (Number.isNaN(dt.getTime())) return false;
        return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === todayIst;
      }).length;

      const lastActiveMs = params.leadActivities
        .filter((a) => (a.performedBy || '').trim().toLowerCase() === execLower)
        .reduce((max, a) => {
          const ts = new Date(a.createdAt).getTime();
          return !Number.isNaN(ts) && ts > max ? ts : max;
        }, 0);

      const attempts = Math.max(
        actsCalls.length,
        mine.reduce((s, l) => s + (l.callAttempts || 0), 0),
      );
      const connected = Math.max(
        actsCalls.filter((a) => a.isConnected).length,
        mine.reduce((s, l) => s + (l.callsConnected || 0), 0),
      );
      const avgAttemptsPerLead = mine.length > 0 ? Math.round((attempts / mine.length) * 10) / 10 : 0;

      const speeds = mine.map((l) => getSpeedToLeadMinutes(l)).filter((m): m is number => m !== null);
      const under15 = speeds.filter((m) => m <= 15).length;
      const medianSpeedMins = computeMedian(speeds);

      const converted = params.leads.filter((l) => {
        if (l.stage !== 'Converted') return false;
        const closer = (l.convertedBy || l.assignedTo || '').trim().toLowerCase();
        return closer === execLower;
      });
      const lostMine = mine.filter((l) => l.stage === 'Lost');
      const badNumberCount = lostMine.filter((l) =>
        /invalid|wrong|contact_issue|fake|duplicate/i.test(`${l.deadReasonCode || ''} ${l.lostReason || ''}`),
      ).length;
      const qualPlus = mine.filter((l) => l.stage !== 'New' && l.stage !== 'Lost').length;
      const qualPlusPct = mine.length > 0 ? Math.round((qualPlus / mine.length) * 100) : 0;

      const reasonMap = new Map<string, number>();
      for (const ll of lostMine) {
        const resolved = resolveDeadReasonFromLegacy(ll.lostReason || null, ll.deadReasonCategory, ll.deadReasonCode);
        const spec = getDeadReasonMeta(resolved.code, resolved.category);
        const lbl =
          spec.code === 'legacy_uncategorized' && ll.lostReason && ll.lostReason !== 'Other'
            ? ll.lostReason
            : spec.label;
        reasonMap.set(lbl, (reasonMap.get(lbl) || 0) + 1);
      }
      const topLostReason = Array.from(reasonMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';

      const srcMap = new Map<string, number>();
      for (const l of mine) {
        srcMap.set(l.source, (srcMap.get(l.source) || 0) + 1);
      }
      const topSource = Array.from(srcMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';

      const avgReadiness =
        mine.length > 0
          ? Math.round(mine.reduce((s, l) => s + (l.readinessScore || 0), 0) / mine.length)
          : 0;
      const staleLeadsList = mine
        .filter((l) => isLeadStale(l, latestActivityMap, 7, nowMs))
        .sort((a, b) => (b.readinessScore || 0) - (a.readinessScore || 0));
      const staleCount = staleLeadsList.length;
      const proformaCount = Array.from(mineIds).reduce((s, id) => s + (proformaLeadIds.get(id) || 0), 0);
      const samplesSent = Array.from(mineIds).filter((id) => sampleLeadIds.has(id)).length;
      const connectRate = attempts > 0 ? Math.round((connected / attempts) * 100) : 0;
      const slaPct = speeds.length > 0 ? Math.round((under15 / speeds.length) * 100) : 0;

      let signal: 'Top Closer' | 'High Connect' | 'Slow SLA' | 'Follow-Up Gap' | 'Active' | 'Idle' = 'Active';
      let coachingTip = 'Maintain daily cadence & advance high-readiness Negotiation leads.';
      if (exec.toLowerCase() === 'unassigned') {
        signal = 'Follow-Up Gap';
        coachingTip = `${mine.length} lead(s) have no assigned executive — allocate immediately to prevent SLA breach.`;
      } else if (converted.length >= 2) {
        signal = 'Top Closer';
        coachingTip = `Strong closer (${converted.length} won). Replicate winning pitch & follow-up cadence with team.`;
      } else if (mine.length > 0 && attempts === 0) {
        signal = 'Idle';
        coachingTip = `${mine.length} lead(s) assigned with 0 logged calls — audit attendance & trigger Call Mode queue.`;
      } else if (staleCount >= 3 && staleCount / Math.max(1, mine.length) >= 0.4) {
        signal = 'Follow-Up Gap';
        coachingTip = `${staleCount} active lead(s) untouched for 7+ days — run a focused callback sprint today.`;
      } else if (speeds.length >= 3 && slaPct < 30) {
        signal = 'Slow SLA';
        coachingTip = `Only ${slaPct}% dialed within 15 mins (median ${formatMinutesHuman(medianSpeedMins)}). Prioritize New Uncalled queue.`;
      } else if (avgAttemptsPerLead < 1.8 && mine.length >= 5) {
        coachingTip = `Low persistence (${avgAttemptsPerLead} dials/lead) — push 7-touch Smart Sequences before marking Lost.`;
      } else if (attempts >= 5 && connectRate >= 50) {
        signal = 'High Connect';
        coachingTip = `Great ${connectRate}% connect rate — focus on moving Qualified leads to Proforma / Sample Kit.`;
      }

      return {
        exec,
        assigned: mine.length,
        attempts,
        connected,
        callsToday,
        avgAttemptsPerLead,
        connectRate,
        slaPct,
        medianSpeedMins,
        qualPlusPct,
        proformaCount,
        samplesSent,
        avgReadiness,
        staleCount,
        staleLeads: staleLeadsList.slice(0, 8).map((l) => ({
          id: l.id,
          firmName: l.firmName,
          stage: l.stage,
          phone: l.phoneNormalized || '',
          readinessScore: l.readinessScore || 0,
          value: l.expectedFirstOrderValue || 0,
        })),
        lostCount: lostMine.length,
        badNumberCount,
        topLostReason,
        topSource,
        lastActiveAt: lastActiveMs > 0 ? new Date(lastActiveMs).toISOString() : null,
        coachingTip,
        convertedCount: converted.length,
        convertedVal: converted.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0),
        signal,
      };
    })
    .filter((r) => r.assigned > 0 || r.attempts > 0 || r.convertedCount > 0)
    .sort((a, b) => b.convertedCount - a.convertedCount || b.assigned - a.assigned);
}

/**
 * Structured Lost / Dead Deal Root-Cause Autopsy (reads deadReasonCode/Category + fallback to lostReason!).
 */
export function computeStructuredLostReasons(leads: Lead[]) {
  const lostLeads = leads.filter((l) => l.stage === 'Lost');
  const map = new Map<
    string,
    {
      label: string;
      category: string;
      count: number;
      lostValue: number;
      isContactWaste: boolean;
      leads: { id: string; firmName: string; phone: string; source: string; assignedTo: string; note: string; value: number }[];
    }
  >();
  const categoryMap = new Map<string, { name: string; count: number; value: number; isWaste: boolean }>();

  let recoverableCount = 0;
  let recoverableValue = 0;
  let legacyCount = 0;

  for (const l of lostLeads) {
    const resolved = resolveDeadReasonFromLegacy(l.lostReason || null, l.deadReasonCategory, l.deadReasonCode);
    const spec = getDeadReasonMeta(resolved.code, resolved.category);

    const key = spec.code || 'legacy_uncategorized';
    const isLegacy = key === 'legacy_uncategorized' && (!l.lostReason || l.lostReason === 'Other');
    if (isLegacy) legacyCount += 1;

    const label =
      key === 'legacy_uncategorized' && l.lostReason && l.lostReason !== 'Other'
        ? l.lostReason
        : spec.label;
    const catName = spec.categoryLabel || 'Uncategorized';
    const isContactWaste =
      spec.category === 'contact_issue' || /wrong|invalid|duplicate|not\s*reachable/i.test(label);

    if (!isContactWaste) {
      recoverableCount += 1;
      recoverableValue += l.expectedFirstOrderValue || 0;
    }

    const prev = map.get(key) || {
      label,
      category: catName,
      count: 0,
      lostValue: 0,
      isContactWaste,
      leads: [],
    };
    prev.count += 1;
    prev.lostValue += l.expectedFirstOrderValue || 0;
    prev.leads.push({
      id: l.id,
      firmName: l.firmName,
      phone: l.phoneNormalized || '',
      source: l.source,
      assignedTo: l.assignedTo || 'Unassigned',
      note: l.deadNote || l.lostReason || '',
      value: l.expectedFirstOrderValue || 0,
    });
    map.set(key, prev);

    const prevCat = categoryMap.get(catName) || { name: catName, count: 0, value: 0, isWaste: isContactWaste };
    prevCat.count += 1;
    prevCat.value += l.expectedFirstOrderValue || 0;
    categoryMap.set(catName, prevCat);
  }

  const totalLost = Math.max(1, lostLeads.length);
  const rows = Array.from(map.entries())
    .map(([code, r]) => ({
      code,
      ...r,
      sharePct: Math.round((r.count / totalLost) * 100),
    }))
    .sort((a, b) => b.count - a.count || b.lostValue - a.lostValue);

  const byCategory = Array.from(categoryMap.values()).sort((a, b) => b.count - a.count);

  // Per-source quality / waste comparison
  const srcMap = new Map<string, { source: string; total: number; lost: number; badNumbers: number; commercialLoss: number; won: number }>();
  for (const l of leads) {
    const src = l.source || 'Unknown';
    const cur = srcMap.get(src) || { source: src, total: 0, lost: 0, badNumbers: 0, commercialLoss: 0, won: 0 };
    cur.total += 1;
    if (l.stage === 'Converted') cur.won += 1;
    if (l.stage === 'Lost') {
      cur.lost += 1;
      const txt = `${l.deadReasonCode || ''} ${l.lostReason || ''}`.toLowerCase();
      if (/invalid|wrong|contact_issue|fake|duplicate/.test(txt)) cur.badNumbers += 1;
      else cur.commercialLoss += 1;
    }
    srcMap.set(src, cur);
  }
  const bySourceWaste = Array.from(srcMap.values())
    .filter((s) => s.total > 0)
    .map((s) => ({
      ...s,
      lostPct: Math.round((s.lost / s.total) * 100),
      badNumberPct: Math.round((s.badNumbers / s.total) * 100),
      winPct: Math.round((s.won / s.total) * 100),
    }))
    .sort((a, b) => b.lost - a.lost || b.total - a.total);

  const wasteCount = lostLeads.filter((l) => {
    const txt = `${l.deadReasonCode || ''} ${l.lostReason || ''}`.toLowerCase();
    return /invalid|wrong|contact_issue|fake|duplicate/.test(txt);
  }).length;

  return {
    totalLostCount: lostLeads.length,
    totalLostValue: lostLeads.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0),
    contactWasteCount: wasteCount,
    contactWastePct: lostLeads.length > 0 ? Math.round((wasteCount / lostLeads.length) * 100) : 0,
    recoverableCount,
    recoverableValue,
    legacyCount,
    rows,
    byCategory,
    bySourceWaste,
  };
}

/**
 * Rich Forecast + Proforma Backing + Stale Risk + 3 Scenarios.
 */
export function computeForecastMetrics(params: {
  leads: Lead[];
  proformas: LeadProforma[];
  latestActivityMap: Map<string, number>;
  targets: AcquisitionTarget[];
  monthKey: string;
}) {
  const activeAndConverted = params.leads.filter((l) => l.stage !== 'Lost');
  const stageRows = LEAD_STAGES.filter((s) => s !== 'Lost').map((stage) => {
    const list = params.leads.filter((l) => l.stage === stage);
    const rawVal = list.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
    const prob = STAGE_PROBABILITY_WEIGHTS[stage];
    const weightedVal = Math.round(rawVal * prob);
    const avgDeal = list.length > 0 ? Math.round(rawVal / list.length) : 0;
    const staleCount =
      stage === 'Converted'
        ? 0
        : list.filter((l) => isLeadStale(l, params.latestActivityMap, 14)).length;
    return {
      stage,
      shortStage: getShortStageLabel(stage),
      count: list.length,
      avgDeal,
      probPct: Math.round(prob * 100),
      rawVal,
      weightedVal,
      staleCount,
    };
  });

  const liveProformas = params.proformas.filter((p) => !p.deletedAt && p.status !== ('Cancelled' as any));
  const proformaLeadSet = new Set(liveProformas.map((p) => p.leadId).filter(Boolean) as string[]);
  const proformaTotalValue = liveProformas.reduce((s, p) => s + (Number(p.grandTotal) || 0), 0);
  const convertedProformaValue = liveProformas
    .filter((p) => Boolean(p.convertedAt))
    .reduce((s, p) => s + (Number(p.grandTotal) || 0), 0);
  const unpaidProformaValue = Math.max(0, proformaTotalValue - convertedProformaValue);

  const totalRaw = stageRows.reduce((s, r) => s + r.rawVal, 0);
  const totalWeighted = stageRows.reduce((s, r) => s + r.weightedVal, 0);
  const conservative = Math.round(
    convertedProformaValue + unpaidProformaValue * 0.6 +
      activeAndConverted
        .filter((l) => l.stage === 'Monopoly Reserved' && !proformaLeadSet.has(l.id))
        .reduce((s, l) => s + (l.expectedFirstOrderValue || 0) * 0.7, 0),
  );
  const stalePipelineList = activeAndConverted.filter(
    (l) =>
      (l.stage === 'Pitching & Negotiation' || l.stage === 'Price List / Sample Kit Sent') &&
      isLeadStale(l, params.latestActivityMap, 14),
  );

  const monthTargets = params.targets.filter((t) => t.monthKey === params.monthKey);
  const monthlyTargetRev = monthTargets.reduce((s, t) => s + (t.targetRevenue || 0), 0);
  const monthlyTargetConv = monthTargets.reduce((s, t) => s + (t.targetConversions || 0), 0);
  const actualConvRev = params.leads
    .filter((l) => l.stage === 'Converted')
    .reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);

  return {
    stageRows,
    totalRaw,
    totalWeighted,
    conservative,
    upside: totalRaw,
    proformaCount: liveProformas.length,
    proformaTotalValue,
    unpaidProformaValue,
    convertedProformaValue,
    staleNegotiationCount: stalePipelineList.length,
    staleNegotiationValue: stalePipelineList.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0),
    monthlyTargetRev,
    monthlyTargetConv,
    actualConvRev,
  };
}

/**
 * Territory + Product Molecules + Sample Kit & Approval ROI (Pharma-specific intelligence!).
 */
export function computeTerritoryAndProductIntel(params: {
  leads: Lead[];
  sampleDispatches: LeadSampleDispatch[];
  rateApprovals: AcquisitionRateApproval[];
}) {
  // 1. State breakdown
  const stateMap = new Map<
    string,
    { state: string; total: number; active: number; converted: number; monopoly: number; value: number; sources: Map<string, number> }
  >();
  for (const l of params.leads) {
    const st = (l.state || '').trim() || 'Unknown State';
    if (!stateMap.has(st)) {
      stateMap.set(st, { state: st, total: 0, active: 0, converted: 0, monopoly: 0, value: 0, sources: new Map() });
    }
    const row = stateMap.get(st)!;
    row.total += 1;
    if (l.stage !== 'Lost' && l.stage !== 'Converted') row.active += 1;
    if (l.stage === 'Converted') row.converted += 1;
    if (l.stage === 'Monopoly Reserved') row.monopoly += 1;
    if (l.stage !== 'Lost') row.value += l.expectedFirstOrderValue || 0;
    row.sources.set(l.source, (row.sources.get(l.source) || 0) + 1);
  }
  const topStates = Array.from(stateMap.values())
    .map((r) => {
      let topSource = '—';
      let best = 0;
      for (const [src, cnt] of r.sources.entries()) {
        if (cnt > best) {
          best = cnt;
          topSource = src;
        }
      }
      return { state: r.state, total: r.total, active: r.active, converted: r.converted, monopoly: r.monopoly, value: r.value, topSource };
    })
    .sort((a, b) => b.total - a.total || b.value - a.value)
    .slice(0, 10);

  // 2. Top demanded molecules
  const molMap = new Map<string, number>();
  for (const l of params.leads) {
    for (const raw of l.demandedMolecules || []) {
      const m = (raw || '').trim();
      if (!m) continue;
      molMap.set(m, (molMap.get(m) || 0) + 1);
    }
  }
  const topMolecules = Array.from(molMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  // 3. Sample kit funnel
  const leadIds = new Set(params.leads.map((l) => l.id));
  const scopedSamples = params.sampleDispatches.filter((s) => leadIds.has(s.leadId));
  const deliveredIds = new Set(
    scopedSamples.filter((s) => s.deliveryStatus === ('Delivered' as any)).map((s) => s.leadId),
  );
  const convertedAfterSample = params.leads.filter(
    (l) => deliveredIds.has(l.id) && l.stage === 'Converted',
  ).length;

  // 4. Rate approval summary
  const scopedApprovals = params.rateApprovals.filter((r) => leadIds.has(r.leadId));

  return {
    topStates,
    topMolecules,
    samples: {
      total: scopedSamples.length,
      delivered: deliveredIds.size,
      inTransit: scopedSamples.filter((s) => /transit|dispatched|picked/i.test(s.deliveryStatus || '')).length,
      convertedAfterSample,
      convRatePct: deliveredIds.size > 0 ? Math.round((convertedAfterSample / deliveredIds.size) * 100) : 0,
    },
    approvals: {
      total: scopedApprovals.length,
      pending: scopedApprovals.filter((a) => a.status === 'Pending').length,
      approved: scopedApprovals.filter((a) => a.status === 'Approved').length,
      countered: scopedApprovals.filter((a) => a.status === 'Counter-Offered').length,
      rejected: scopedApprovals.filter((a) => a.status === 'Rejected').length,
      expectedValue: scopedApprovals.reduce((s, a) => s + (a.expectedOrderValue || 0), 0),
    },
  };
}

/**
 * Deterministic executive insight callouts from real filtered metrics.
 */
export function buildSmartAnalyticsInsights(params: {
  allLeadsUnfiltered: Lead[];
  velocity: ReturnType<typeof computeVelocityMetrics>;
  forecast: ReturnType<typeof computeForecastMetrics>;
  lost: ReturnType<typeof computeStructuredLostReasons>;
  includeBulkCsv: boolean;
}): { tone: 'emerald' | 'amber' | 'rose' | 'info'; text: string }[] {
  const insights: { tone: 'emerald' | 'amber' | 'rose' | 'info'; text: string }[] = [];

  if (
    params.includeBulkCsv &&
    params.velocity.inboundContactedCount > 0 &&
    params.velocity.inboundSlaPct > params.velocity.slaCompliancePct + 5
  ) {
    insights.push({
      tone: 'info',
      text: `Bulk CSV imports pull SLA down to ${params.velocity.slaCompliancePct}% — true Inbound SLA is ${params.velocity.inboundSlaPct}%. Toggle off "Include Bulk CSV" to inspect live ad-lead speed.`,
    });
  }

  if (params.forecast.staleNegotiationCount > 0) {
    insights.push({
      tone: 'amber',
      text: `${params.forecast.staleNegotiationCount} lead(s) in Negotiation / Sample Sent have zero activity in 14+ days — review before counting on full weighted forecast.`,
    });
  }

  if (params.forecast.proformaCount > 0) {
    insights.push({
      tone: 'emerald',
      text: `${params.forecast.proformaCount} real Proforma Invoice(s) back ${formatCompactInrAxis(params.forecast.proformaTotalValue)} of active pipeline (higher confidence than flat stage estimates).`,
    });
  }

  if (params.lost.contactWastePct >= 20 && params.lost.totalLostCount >= 3) {
    insights.push({
      tone: 'rose',
      text: `${params.lost.contactWastePct}% of lost leads (${params.lost.contactWasteCount}/${params.lost.totalLostCount}) are wrong/invalid numbers — tighten Meta Instant Form phone verification.`,
    });
  }

  return insights.slice(0, 3);
}
