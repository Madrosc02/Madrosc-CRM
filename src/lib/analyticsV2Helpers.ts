import { normalizeTerritoryName } from './commercialCockpitHelpers';
import { formatLakhs } from './currencyFormat';
import type { Customer } from '../types';
import type { ReconciledOrderRecord } from './analyticsHubEngine';

export interface DynamicYAxisResult {
  yAxisMax: number;
  yAxisTicks: number[];
}

/**
 * Computes a clean dynamic Y-axis ceiling (~22% headroom above max value)
 * so ₹5.59L sales plots cleanly on ₹0–₹7L/₹8L instead of squashing on ₹40L.
 */
export function computeDynamicYAxis(maxActual: number, maxTarget = 0): DynamicYAxisResult {
  const rawMax = Math.max(Number(maxActual) || 0, Number(maxTarget) || 0);
  if (rawMax <= 0) {
    return { yAxisMax: 100_000, yAxisTicks: [0, 25_000, 50_000, 75_000, 100_000] };
  }
  const targetCeil = rawMax * 1.22;
  const roughStep = targetCeil / 4;

  // Choose clean INR step sizes (10K, 25K, 50K, 1L, 2L, 2.5L, 5L, 10L, 20L, 25L, 50L)
  const niceSteps = [
    10_000, 25_000, 50_000, 100_000, 200_000, 250_000, 500_000,
    1_000_000, 2_000_000, 2_500_000, 5_000_000, 10_000_000,
  ];
  let step = niceSteps.find((s) => s >= roughStep);
  if (!step) {
    step = Math.ceil(roughStep / 10_000_000) * 10_000_000;
  }
  const yAxisMax = step * 4;
  return {
    yAxisMax,
    yAxisTicks: [0, step, step * 2, step * 3, yAxisMax],
  };
}

/**
 * Formats location cleanly: deduplicates identical district/state segments,
 * strips trailing punctuation, fixes casing, and shortens Jammu & Kashmir.
 * Examples:
 *  - ("kanuj up", "kanuj up") -> "Kanuj UP"
 *  - ("Shravasti", "Shravasti") -> "Shravasti"
 *  - ("", "Telangana.") -> "Telangana"
 *  - ("Baramulla", "Jammu and kashmir") -> "Baramulla, J&K"
 */
export function formatCleanLocation(
  district?: string | null,
  state?: string | null,
): string {
  const cleanPart = (raw?: string | null): string => {
    if (!raw) return '';
    const norm = normalizeTerritoryName(raw);
    if (norm === 'Unspecified') return '';
    if (/^jammu\s+(and|&)\s+kashmir$/i.test(norm)) return 'J&K';
    return norm;
  };

  const d = cleanPart(district);
  const s = cleanPart(state);

  if (!d && !s) return 'Location pending';
  if (!d) return s;
  if (!s) return d;

  const dKey = d.toLowerCase().replace(/[^a-z0-9]/g, '');
  const sKey = s.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (dKey === sKey) return d;
  if (dKey.includes(sKey) && sKey.length >= 4) return d;
  if (sKey.includes(dKey) && dKey.length >= 4) return s;

  return `${d}, ${s}`;
}

export interface TrueLastBilledResult {
  lastDateIso: string | null;
  daysAgo: number | null;
  label: string;
}

/**
 * Derives true elapsed days strictly from non-null actual billed invoice/sale dates.
 * NEVER returns "0d since last order" when no billed invoice date exists!
 */
export function computeTrueLastBilled(
  customerId: string,
  orders: ReconciledOrderRecord[],
  now: Date = new Date(),
): TrueLastBilledResult {
  let latestMs = -Infinity;
  let latestIso: string | null = null;

  for (const o of orders) {
    if (o.customerId !== customerId || o.amount <= 0) continue;
    const ms = o.dateObj.getTime();
    if (Number.isNaN(ms)) continue;
    if (ms > latestMs) {
      latestMs = ms;
      latestIso = o.date;
    }
  }

  if (!latestIso || latestMs === -Infinity) {
    return {
      lastDateIso: null,
      daysAgo: null,
      label: 'No billed orders',
    };
  }

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const invDate = new Date(latestMs);
  const invMidnight = new Date(invDate.getFullYear(), invDate.getMonth(), invDate.getDate()).getTime();
  const diffDays = Math.max(0, Math.round((todayMidnight - invMidnight) / 86_400_000));

  return {
    lastDateIso: latestIso,
    daysAgo: diffDays,
    label: diffDays === 0 ? 'Billed today' : `${diffDays}d ago`,
  };
}

/**
 * Days Sales Outstanding (DSO) = (Open Receivables / Period Sales) * Period Days.
 * Returns null when period sales are 0 so UI displays "—".
 */
export function computeDsoDays(
  openReceivables: number,
  periodSales: number,
  periodDays: number,
): number | null {
  const safeSales = Number(periodSales) || 0;
  if (safeSales <= 0) return null;
  const safeRec = Math.max(0, Number(openReceivables) || 0);
  const safeDays = Math.max(1, Math.round(Number(periodDays) || 30));
  const raw = Math.round((safeRec / safeSales) * safeDays);
  return Math.min(365, Math.max(0, raw));
}

export interface ParetoRow {
  customerId: string;
  name: string;
  revenue: number;
  sharePct: number;
  cumulativePct: number;
}

export interface ParetoSummary {
  top5Pct: number;
  top5Revenue: number;
  totalRevenue: number;
  riskLabel: 'Balanced' | 'Moderate' | 'High Dependency';
  top10: ParetoRow[];
}

export function computeParetoConcentration(
  customers: Customer[],
  revenueByCustomerId: Map<string, number>,
): ParetoSummary {
  const ranked = customers
    .map((c) => ({
      customerId: c.id,
      name: c.firmName || c.name || 'Partner',
      revenue: Math.max(0, revenueByCustomerId.get(c.id) ?? Number(c.salesThisMonth) ?? 0),
    }))
    .filter((r) => r.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue);

  const totalRevenue = ranked.reduce((s, r) => s + r.revenue, 0);
  if (totalRevenue <= 0) {
    return {
      top5Pct: 0,
      top5Revenue: 0,
      totalRevenue: 0,
      riskLabel: 'Balanced',
      top10: [],
    };
  }

  let running = 0;
  const top10: ParetoRow[] = ranked.slice(0, 10).map((r) => {
    running += r.revenue;
    return {
      ...r,
      sharePct: Math.round((r.revenue / totalRevenue) * 1000) / 10,
      cumulativePct: Math.round((running / totalRevenue) * 1000) / 10,
    };
  });

  const top5Revenue = ranked.slice(0, 5).reduce((s, r) => s + r.revenue, 0);
  const top5Pct = Math.round((top5Revenue / totalRevenue) * 100);
  const riskLabel: ParetoSummary['riskLabel'] =
    top5Pct > 70 ? 'High Dependency' : top5Pct >= 50 ? 'Moderate' : 'Balanced';

  return {
    top5Pct,
    top5Revenue,
    totalRevenue,
    riskLabel,
    top10,
  };
}

/**
 * Detects if >60% of period revenue clusters on a single actual invoice date.
 */
export function detectBulkSpike(
  dailyPoints: { date: string; amount: number }[],
): { date: string; sharePct: number; amount: number } | null {
  const total = dailyPoints.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  if (total <= 0 || dailyPoints.length < 2) return null;
  let peak = dailyPoints[0];
  for (const p of dailyPoints) {
    if ((Number(p.amount) || 0) > (Number(peak.amount) || 0)) peak = p;
  }
  const sharePct = Math.round(((Number(peak.amount) || 0) / total) * 100);
  if (sharePct > 60) {
    return { date: peak.date, sharePct, amount: Number(peak.amount) || 0 };
  }
  return null;
}

export interface HealthPillar {
  label: string;
  score: number;
  tone: 'emerald' | 'blue' | 'amber' | 'rose';
  detail: string;
}

export interface FourPillarHealth {
  overallScore: number;
  label: 'Strong' | 'Fair' | 'At Risk';
  pillars: HealthPillar[];
  win: string;
  bottleneck: string;
  action: string;
}

export function computeFourPillarHealth(params: {
  mtdBilled: number;
  targetToDate: number;
  openReceivables: number;
  overdue31Plus: number;
  activeCount: number;
  totalCount: number;
  highRiskCount: number;
}): FourPillarHealth {
  const {
    mtdBilled,
    targetToDate,
    openReceivables,
    overdue31Plus,
    activeCount,
    totalCount,
    highRiskCount,
  } = params;

  const paceScore =
    targetToDate > 0
      ? Math.min(100, Math.round((mtdBilled / targetToDate) * 100))
      : mtdBilled > 0
        ? 100
        : 0;

  const overdueRatio = openReceivables > 0 ? overdue31Plus / openReceivables : 0;
  const creditScore = Math.max(0, Math.min(100, Math.round((1 - overdueRatio) * 100)));

  const activationScore =
    totalCount > 0 ? Math.min(100, Math.round((activeCount / totalCount) * 100)) : 0;

  const riskRatio = totalCount > 0 ? highRiskCount / totalCount : 0;
  const reorderScore = Math.max(0, Math.min(100, Math.round((1 - riskRatio * 2) * 100)));

  // Weighted MNC overall score
  const overallScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(paceScore * 0.3 + creditScore * 0.25 + activationScore * 0.25 + reorderScore * 0.2),
    ),
  );

  const label: FourPillarHealth['label'] =
    overallScore >= 75 ? 'Strong' : overallScore >= 50 ? 'Fair' : 'At Risk';

  const toneFor = (s: number): HealthPillar['tone'] =>
    s >= 75 ? 'emerald' : s >= 50 ? 'blue' : s >= 30 ? 'amber' : 'rose';

  const pillars: HealthPillar[] = [
    {
      label: 'Sales Pace vs Target',
      score: paceScore,
      tone: toneFor(paceScore),
      detail: `${formatLakhs(mtdBilled)} vs ${formatLakhs(targetToDate)}`,
    },
    {
      label: 'Receivables & Credit Health',
      score: creditScore,
      tone: toneFor(creditScore),
      detail: overdue31Plus > 0 ? `${formatLakhs(overdue31Plus)} >30d overdue` : '100% current',
    },
    {
      label: `Partner Activation (${activeCount}/${totalCount})`,
      score: activationScore,
      tone: toneFor(activationScore),
      detail: `${Math.max(0, totalCount - activeCount)} zero-order`,
    },
    {
      label: 'Reorder Consistency',
      score: reorderScore,
      tone: toneFor(reorderScore),
      detail: highRiskCount > 0 ? `${highRiskCount} at-risk` : '0 high-risk',
    },
  ];

  const sortedByWeakest = [...pillars].sort((a, b) => a.score - b.score);
  const strongest = [...pillars].sort((a, b) => b.score - a.score)[0];
  const weakest = sortedByWeakest[0];
  const zeroOrders = Math.max(0, totalCount - activeCount);

  return {
    overallScore,
    label,
    pillars,
    win: `${strongest.label}: ${strongest.score}/100 (${strongest.detail}).`,
    bottleneck: `${weakest.label} is lowest at ${weakest.score}/100 (${weakest.detail}).`,
    action:
      zeroOrders > 0
        ? `Prioritize ${zeroOrders} zero-order partners in Call Mode to lift activation above 40%.`
        : overdue31Plus > 0
          ? `Collect ${formatLakhs(overdue31Plus)} overdue invoices to keep credit lines healthy.`
          : 'Maintain reorder momentum and expand monopoly coverage in vacant districts.',
  };
}

export function buildLocalCeoDiagnosticBrief(params: {
  scopeLabel: string;
  periodRevenue: number;
  activationPct: number;
  activeCount: number;
  totalCount: number;
  dsoDays: number | null;
  paretoTop5Pct: number;
  overdueAmount: number;
  topOpportunities: { name: string; avg3m: number }[];
}): string {
  const zeroCount = Math.max(0, params.totalCount - params.activeCount);
  const opps = params.topOpportunities
    .slice(0, 3)
    .map((o) => `${o.name} (${formatLakhs(o.avg3m)}/mo)`)
    .join(', ');

  return [
    `### CEO Diagnostic Brief · ${params.scopeLabel}`,
    `- **Revenue & Working Capital:** Period billing stands at **${formatLakhs(params.periodRevenue)}** with DSO at **${params.dsoDays !== null ? `${params.dsoDays} days` : '—'}** and **${formatLakhs(params.overdueAmount)}** overdue (>30d).`,
    `- **Partner Activation Gap:** **${params.activeCount}/${params.totalCount} (${params.activationPct.toFixed(1)}%)** accounts have billed MTD; **${zeroCount}** active franchise accounts remain at ₹0.`,
    `- **Concentration Risk:** Top-5 partners drive **${params.paretoTop5Pct}%** of period revenue (${params.paretoTop5Pct > 70 ? 'high dependency — diversify urgently' : params.paretoTop5Pct >= 50 ? 'moderate concentration' : 'well balanced'}).`,
    `- **Immediate Action:** Launch Call Mode reactivation targeting top dormant accounts${opps ? `: **${opps}**` : ''}.`,
  ].join('\n');
}
