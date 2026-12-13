import type {
  Customer,
  Invoice,
  Payment,
  Product,
  Quote,
  Remark,
  Sale,
  UserSettings,
} from '@/types';
import { parseActivityRemark } from './activityTelemetry';
import { computeReceivablesAgingBuckets } from './commercialOverviewMetrics';
import { formatINR } from './currencyFormat';
import {
  computeSeasonalPacingTarget,
  extractOwnerTag,
  getPcdBaselineCumulativeShare,
} from './pacingAndRouting';
import {
  extractGapReasons,
  extractPartnerMeta,
  normalizeTerritoryPart,
} from './partnerMetadata';
import { getExecutiveQuotas } from './workspace';

const DAY_MS = 1000 * 60 * 60 * 24;

export const PCD_THERAPEUTIC_DIVISIONS = [
  'Cardio-Diabetic',
  'Antibiotics',
  'Gastroenterology',
  'Ortho-Neuro',
  'Pediatrics',
  'Dermatology',
  'Critical Care',
  'General',
] as const;

export const PCD_LOSS_DRIVER_LABELS = [
  'Net Rate / Margin Gap',
  'Molecule / SKU Stockout',
  'Credit Limit Hold',
  'Competitor Scheme Offer',
  'Short Expiry Concern',
] as const;

export function parseLocalDate(dateStr?: string | null): Date {
  if (!dateStr) return new Date(NaN);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(dateStr);
}

export function normalizeTherapeuticDivision(raw?: string | null): string | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes('cardio') || lower.includes('diab')) return 'Cardio-Diabetic';
  if (lower.includes('antibio') || lower.includes('infect')) return 'Antibiotics';
  if (lower.includes('gastro') || lower.includes('ppi')) return 'Gastroenterology';
  if (lower.includes('ortho') || lower.includes('neuro')) return 'Ortho-Neuro';
  if (lower.includes('pedi')) return 'Pediatrics';
  if (lower.includes('derm')) return 'Dermatology';
  if (lower.includes('critical') || lower.includes('icu')) return 'Critical Care';
  if (lower.includes('gyna') || lower.includes('gyne')) return 'Gynecology';
  if (lower.includes('nutra') || lower.includes('vitamin') || lower.includes('general')) {
    return 'General';
  }
  return null;
}

function extractCustomerDivisions(customer: Customer): string[] {
  const found = new Set<string>();
  for (const div of customer.coveredDivisions || []) {
    const norm = normalizeTherapeuticDivision(div);
    if (norm && norm !== 'General') found.add(norm);
  }
  for (const tag of customer.tags || []) {
    if (
      /^(owner|city|pin|gstin|dlexp|dl20b|dl21b|agreement|monoexp|lockedpins|divs|potential|fieldmrs|promoytd|paymode|chqret|creditlimit|contact|gapreason):/i.test(
        tag,
      )
    ) {
      continue;
    }
    const norm = normalizeTherapeuticDivision(tag);
    if (norm && norm !== 'General') found.add(norm);
  }
  return Array.from(found);
}

export interface ReconciledOrderRecord {
  id: string;
  customerId: string;
  amount: number;
  date: string;
  dateObj: Date;
  source: 'sale' | 'invoice';
}

/**
 * Reconciles sales rows + non-overlapping uploaded invoices into one canonical order dataset.
 */
export function buildReconciledOrders(
  sales: Sale[],
  invoices: Invoice[],
  allowedCustomerIds?: Set<string>,
): ReconciledOrderRecord[] {
  const records: ReconciledOrderRecord[] = [];
  const scopedSales = allowedCustomerIds
    ? sales.filter((s) => allowedCustomerIds.has(s.customerId))
    : sales;

  for (const s of scopedSales) {
    const d = parseLocalDate(s.date);
    const amt = Number(s.amount) || 0;
    if (Number.isNaN(d.getTime()) || amt <= 0) continue;
    records.push({
      id: `sale-${s.id}`,
      customerId: s.customerId,
      amount: amt,
      date: s.date.slice(0, 10),
      dateObj: d,
      source: 'sale',
    });
  }

  const scopedInvoices = allowedCustomerIds
    ? invoices.filter((inv) => allowedCustomerIds.has(inv.customerId))
    : invoices;

  for (const inv of scopedInvoices) {
    const d = parseLocalDate(inv.date);
    const amt = Number(inv.totalAmount) || 0;
    if (Number.isNaN(d.getTime()) || amt <= 0) continue;
    const invDate = inv.date.slice(0, 10);
    const invMonth = invDate.slice(0, 7);

    const alreadyInSales = records.some(
      (r) =>
        r.customerId === inv.customerId &&
        Math.abs(r.amount - amt) < 1 &&
        (r.date === invDate || r.date.slice(0, 7) === invMonth),
    );
    if (!alreadyInSales) {
      records.push({
        id: `inv-${inv.id}`,
        customerId: inv.customerId,
        amount: amt,
        date: invDate,
        dateObj: d,
        source: 'invoice',
      });
    }
  }

  return records;
}

export interface UnifiedPeriodMetrics {
  monthlyTarget: number;
  periodOrders: ReconciledOrderRecord[];
  periodRevenue: number;
  orderCount: number;
  avgOrderValue: number;
  mtdBilledRevenue: number;
  prevMonthRevenue: number;
  momGrowthPct: number;
  targetAchievementPct: number;
  totalOutstanding: number;
  activeAccountCount: number;
  totalAccountCount: number;
}

export function computeUnifiedPeriodMetrics(params: {
  allCustomers: Customer[];
  scopedCustomers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  userSettings: UserSettings | null;
  dateRange?: { start: string; end: string };
  now?: Date;
}): UnifiedPeriodMetrics {
  const {
    allCustomers,
    scopedCustomers,
    sales,
    invoices,
    userSettings,
    dateRange,
    now = new Date(),
  } = params;

  const allowedIds = new Set(scopedCustomers.map((c) => c.id));
  const allOrders = buildReconciledOrders(sales, invoices, allowedIds);

  const hasRange = Boolean(dateRange?.start && dateRange?.end);
  const startDate = hasRange ? parseLocalDate(dateRange!.start) : new Date(NaN);
  const endDate = hasRange ? parseLocalDate(dateRange!.end) : new Date(NaN);
  if (!Number.isNaN(startDate.getTime())) startDate.setHours(0, 0, 0, 0);
  if (!Number.isNaN(endDate.getTime())) endDate.setHours(23, 59, 59, 999);
  const validRange = !Number.isNaN(startDate.getTime()) && !Number.isNaN(endDate.getTime());

  const periodOrders = validRange
    ? allOrders.filter((o) => o.dateObj >= startDate && o.dateObj <= endDate)
    : allOrders;

  const periodOrderSum = periodOrders.reduce((sum, o) => sum + o.amount, 0);

  // Current calendar month & previous calendar month
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const curMonthStart = new Date(curYear, curMonth, 1, 0, 0, 0, 0);
  const curMonthEnd = new Date(curYear, curMonth + 1, 0, 23, 59, 59, 999);
  const prevMonthStart = new Date(curYear, curMonth - 1, 1, 0, 0, 0, 0);
  const prevMonthEnd = new Date(curYear, curMonth, 0, 23, 59, 59, 999);

  const curMonthOrderSum = allOrders
    .filter((o) => o.dateObj >= curMonthStart && o.dateObj <= curMonthEnd)
    .reduce((sum, o) => sum + o.amount, 0);

  const prevMonthRevenue = allOrders
    .filter((o) => o.dateObj >= prevMonthStart && o.dateObj <= prevMonthEnd)
    .reduce((sum, o) => sum + o.amount, 0);

  const customerMtdSum = scopedCustomers.reduce(
    (sum, c) => sum + (Number(c.salesThisMonth) || 0),
    0,
  );
  const mtdBilledRevenue = curMonthOrderSum > 0 ? curMonthOrderSum : customerMtdSum;

  // Determine if the selected range is within the current calendar month
  const isCurrentMonthRange =
    validRange &&
    startDate.getFullYear() === curYear &&
    startDate.getMonth() === curMonth &&
    endDate.getFullYear() === curYear &&
    endDate.getMonth() === curMonth;

  const periodRevenue =
    isCurrentMonthRange && periodOrderSum === 0 && customerMtdSum > 0
      ? customerMtdSum
      : periodOrderSum;

  const rawTarget = userSettings?.monthlyRevenueTarget || 4000000;
  let monthlyTarget = rawTarget;
  if (scopedCustomers.length !== allCustomers.length) {
    const fullBaseline = allCustomers.reduce((s, c) => s + (Number(c.avg6MoSales) || 0), 0);
    const scopedBaseline = scopedCustomers.reduce((s, c) => s + (Number(c.avg6MoSales) || 0), 0);
    if (fullBaseline > 0) {
      monthlyTarget = Math.round(rawTarget * (scopedBaseline / fullBaseline));
    } else if (allCustomers.length > 0) {
      monthlyTarget = Math.round(rawTarget * (scopedCustomers.length / allCustomers.length));
    }
  }

  const orderCount = periodOrders.length;
  const avgOrderValue = orderCount > 0 ? Math.round(periodRevenue / orderCount) : 0;
  const momGrowthPct =
    prevMonthRevenue > 0
      ? ((mtdBilledRevenue - prevMonthRevenue) / prevMonthRevenue) * 100
      : 0;
  const targetAchievementPct =
    monthlyTarget > 0 ? (mtdBilledRevenue / monthlyTarget) * 100 : 0;

  const totalOutstanding = scopedCustomers.reduce(
    (sum, c) => sum + Math.max(0, Number(c.outstandingBalance) || 0),
    0,
  );
  const activeAccountCount = scopedCustomers.filter(
    (c) => (Number(c.salesThisMonth) || 0) > 0,
  ).length;

  return {
    monthlyTarget,
    periodOrders,
    periodRevenue,
    orderCount,
    avgOrderValue,
    mtdBilledRevenue,
    prevMonthRevenue,
    momGrowthPct,
    targetAchievementPct,
    totalOutstanding,
    activeAccountCount,
    totalAccountCount: scopedCustomers.length,
  };
}

export interface QuotaPacingPoint {
  day: string;
  dayNum: number;
  actual: number | null;
  projected: number | null;
  target: number;
}

export interface QuotaPacingSummary {
  points: QuotaPacingPoint[];
  currentDay: number;
  daysInMonth: number;
  currentBilled: number;
  monthlyTarget: number;
  projectedEnd: number;
  isProjectedToHit: boolean;
  currentDailyRunRate: number;
  requiredDailyRunRate: number;
  targetToDate: number;
  pacingNote: string;
}

export function buildQuotaPacingSummary(params: {
  scopedCustomers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  monthlyTarget: number;
  mtdBilledRevenue: number;
  now?: Date;
}): QuotaPacingSummary {
  const {
    scopedCustomers,
    sales,
    invoices,
    monthlyTarget,
    mtdBilledRevenue,
    now = new Date(),
  } = params;

  const year = now.getFullYear();
  const month = now.getMonth();
  const currentDay = now.getDate();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const allowedIds = new Set(scopedCustomers.map((c) => c.id));
  const orders = buildReconciledOrders(sales, invoices, allowedIds);

  const dailyTotals = new Map<number, number>();
  for (const o of orders) {
    if (o.dateObj.getFullYear() === year && o.dateObj.getMonth() === month) {
      const d = o.dateObj.getDate();
      dailyTotals.set(d, (dailyTotals.get(d) ?? 0) + o.amount);
    }
  }

  const ledgerSumThroughToday = Array.from(dailyTotals.entries())
    .filter(([d]) => d <= currentDay)
    .reduce((sum, [, amt]) => sum + amt, 0);

  // If customer MTD totals exceed daily ledger entries, assign difference on currentDay so Day currentDay == mtdBilledRevenue
  if (mtdBilledRevenue > ledgerSumThroughToday) {
    dailyTotals.set(
      currentDay,
      (dailyTotals.get(currentDay) ?? 0) + (mtdBilledRevenue - ledgerSumThroughToday),
    );
  }

  const currentDailyRunRate = mtdBilledRevenue / Math.max(1, currentDay);
  const remainingDays = Math.max(1, daysInMonth - currentDay);
  const remainingGap = Math.max(0, monthlyTarget - mtdBilledRevenue);
  const requiredDailyRunRate = remainingGap / remainingDays;

  const points: QuotaPacingPoint[] = [];
  let cumulative = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const targetForDay = Math.round(
      monthlyTarget * getPcdBaselineCumulativeShare(d, daysInMonth),
    );
    if (d <= currentDay) {
      cumulative += dailyTotals.get(d) ?? 0;
      points.push({
        day: `Day ${d}`,
        dayNum: d,
        actual: Math.round(cumulative),
        projected: d === currentDay ? Math.round(cumulative) : null,
        target: targetForDay,
      });
    } else {
      const projectedVal = cumulative + currentDailyRunRate * (d - currentDay);
      points.push({
        day: `Day ${d}`,
        dayNum: d,
        actual: null,
        projected: Math.round(projectedVal),
        target: targetForDay,
      });
    }
  }

  const lastPoint = points[points.length - 1];
  const projectedEnd = lastPoint?.projected ?? lastPoint?.actual ?? mtdBilledRevenue;
  const seasonal = computeSeasonalPacingTarget(
    sales.filter((s) => allowedIds.has(s.customerId)),
    monthlyTarget,
    now,
  );

  return {
    points,
    currentDay,
    daysInMonth,
    currentBilled: mtdBilledRevenue,
    monthlyTarget,
    projectedEnd,
    isProjectedToHit: projectedEnd >= monthlyTarget,
    currentDailyRunRate: Math.round(currentDailyRunRate),
    requiredDailyRunRate: Math.round(requiredDailyRunRate),
    targetToDate: seasonal.targetToDate,
    pacingNote: seasonal.note,
  };
}

export type UnifiedRiskLevel = 'High' | 'Medium' | 'Low';

export interface UnifiedClientRisk {
  customerId: string;
  customerName: string;
  tier: Customer['tier'];
  state: string;
  avgMonthlyBilling: number;
  outstandingBalance: number;
  aging0_30: number;
  aging31_60: number;
  aging61_90: number;
  aging90Plus: number;
  overdue31Plus: number;
  daysSinceLastOrder: number;
  riskRatio: number;
  riskScore: number;
  riskLevel: UnifiedRiskLevel;
  factors: string[];
  customer: Customer;
}

/**
 * Single shared client health & risk rule combining:
 * (a) Days Since Last Order and (b) Overdue Receivable Aging.
 */
export function analyzeUnifiedClientRisks(params: {
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  now?: Date;
}): UnifiedClientRisk[] {
  const { customers, invoices, payments, now = new Date() } = params;

  const invByCustomer = new Map<string, Invoice[]>();
  for (const inv of invoices) {
    const arr = invByCustomer.get(inv.customerId) || [];
    arr.push(inv);
    invByCustomer.set(inv.customerId, arr);
  }

  const payByCustomer = new Map<string, Payment[]>();
  for (const pay of payments) {
    const arr = payByCustomer.get(pay.customerId) || [];
    arr.push(pay);
    payByCustomer.set(pay.customerId, arr);
  }

  return customers
    .map((c): UnifiedClientRisk => {
      const custInvoices = invByCustomer.get(c.id) || [];
      const custPayments = payByCustomer.get(c.id) || [];
      const aging = computeReceivablesAgingBuckets({
        scopedCustomers: [c],
        invoices: custInvoices,
        payments: custPayments,
        cutoffEnd: now,
      });

      const aging0_30 = aging.buckets[0]?.amount ?? 0;
      const aging31_60 = aging.buckets[1]?.amount ?? 0;
      const aging61_90 = aging.buckets[2]?.amount ?? 0;
      const aging90Plus = aging.buckets[3]?.amount ?? 0;
      const overdue31Plus = aging31_60 + aging61_90 + aging90Plus;

      const daysSinceLastOrder = Number.isFinite(c.daysSinceLastOrder)
        ? Math.max(0, Math.min(36500, c.daysSinceLastOrder))
        : 0;
      const avgMonthlyBilling = Math.max(0, Number(c.avg6MoSales) || 0);
      const outstandingBalance = Math.max(0, Number(c.outstandingBalance) || 0);
      const riskRatio =
        avgMonthlyBilling > 0
          ? outstandingBalance / avgMonthlyBilling
          : outstandingBalance > 0
            ? 10
            : 0;

      let score = 0;
      const factors: string[] = [];

      // (a) Days Since Last Order (0–50 pts)
      if (daysSinceLastOrder > 90) {
        score += 50;
        factors.push(`Inactive for ${daysSinceLastOrder} days (>90d)`);
      } else if (daysSinceLastOrder > 60) {
        score += 40;
        factors.push(`Inactive for ${daysSinceLastOrder} days (>60d)`);
      } else if (daysSinceLastOrder > 45) {
        score += 30;
        factors.push(`${daysSinceLastOrder} days since last order`);
      } else if (daysSinceLastOrder > 30) {
        score += 20;
        factors.push(`${daysSinceLastOrder} days since last order`);
      } else if (daysSinceLastOrder > 20) {
        score += 10;
      }

      // (b) Overdue Receivable Aging (0–50 pts)
      if (aging90Plus > 0) {
        score += 50;
        factors.push(`90d+ overdue: ${formatINR(aging90Plus)}`);
      } else if (aging61_90 > 0) {
        score += 40;
        factors.push(`61–90d overdue: ${formatINR(aging61_90)}`);
      } else if (aging31_60 > 0) {
        score += 30;
        factors.push(`31–60d overdue: ${formatINR(aging31_60)}`);
      } else if (outstandingBalance > 0 && riskRatio > 1.5) {
        score += 25;
        factors.push(`High exposure (${riskRatio.toFixed(1)}× avg billing)`);
      } else if (c.flag === 'Red') {
        score += 25;
        factors.push('Account flagged Credit Hold');
      }

      if (factors.length === 0 && outstandingBalance > 0) {
        factors.push(`Current open balance: ${formatINR(outstandingBalance)}`);
      }

      const riskScore = Math.min(100, score);
      const riskLevel: UnifiedRiskLevel =
        riskScore >= 60 ? 'High' : riskScore >= 30 ? 'Medium' : 'Low';

      return {
        customerId: c.id,
        customerName: c.firmName || c.name,
        tier: c.tier,
        state: normalizeTerritoryPart(c.state) || 'Unassigned',
        avgMonthlyBilling,
        outstandingBalance,
        aging0_30,
        aging31_60,
        aging61_90,
        aging90Plus,
        overdue31Plus,
        daysSinceLastOrder,
        riskRatio,
        riskScore,
        riskLevel,
        factors,
        customer: c,
      };
    })
    .sort((a, b) => b.riskScore - a.riskScore || b.overdue31Plus - a.overdue31Plus);
}

export interface StateDivisionSummaryRow {
  state: string;
  revenue: number;
  prevRevenue: number;
  target: number;
  achievementPct: number;
  growthPct: number;
  customersCount: number;
  activeCount: number;
  monopolyCount: number;
  overdueExposure: number;
  aov: number;
  districts: string[];
  divisions: Record<string, number>;
  history: number[];
  customers: Customer[];
}

export interface StateDivisionMatrixResult {
  states: StateDivisionSummaryRow[];
  divisions: string[];
  totalRevenue: number;
}

/**
 * Single source of truth for State Revenue, Territory Performance Matrix,
 * and Regional Product Affinity so state totals equal exact sum of division sales.
 */
export function computeStateDivisionMatrix(params: {
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  products: Product[];
  monthlyTarget?: number;
  now?: Date;
}): StateDivisionMatrixResult {
  const { customers, invoices, payments, products, monthlyTarget, now = new Date() } = params;

  const productByBrand = new Map<string, Product>();
  for (const p of products) {
    if (p.brandName) productByBrand.set(p.brandName.trim().toLowerCase(), p);
  }

  const invByCustomer = new Map<string, Invoice[]>();
  for (const inv of invoices) {
    const arr = invByCustomer.get(inv.customerId) || [];
    arr.push(inv);
    invByCustomer.set(inv.customerId, arr);
  }

  const riskByCustomer = new Map<string, UnifiedClientRisk>();
  for (const r of analyzeUnifiedClientRisks({ customers, invoices, payments, now })) {
    riskByCustomer.set(r.customerId, r);
  }

  const fullBaseline = customers.reduce((s, c) => s + (Number(c.avg6MoSales) || 0), 0);

  const stateMap = new Map<
    string,
    {
      revenue: number;
      prevRevenue: number;
      customersCount: number;
      activeCount: number;
      monopolyCount: number;
      overdueExposure: number;
      districts: Set<string>;
      divisions: Record<string, number>;
      history: number[];
      customers: Customer[];
    }
  >();

  const activeDivisionsSet = new Set<string>();

  for (const cust of customers) {
    const state = normalizeTerritoryPart(cust.state) || 'Unassigned';
    if (!stateMap.has(state)) {
      stateMap.set(state, {
        revenue: 0,
        prevRevenue: 0,
        customersCount: 0,
        activeCount: 0,
        monopolyCount: 0,
        overdueExposure: 0,
        districts: new Set<string>(),
        divisions: {},
        history: [0, 0, 0, 0, 0, 0],
        customers: [],
      });
    }
    const entry = stateMap.get(state)!;
    const custRev = Math.round(Math.max(0, Number(cust.salesThisMonth) || 0));
    const prevRev = Math.max(0, Number(cust.avg6MoSales) || 0);
    const meta = extractPartnerMeta(cust);
    const risk = riskByCustomer.get(cust.id);

    entry.revenue += custRev;
    entry.prevRevenue += prevRev;
    entry.customersCount += 1;
    if (custRev > 0) entry.activeCount += 1;
    if (meta.monopolyStatus === 'Monopoly') entry.monopolyCount += 1;
    entry.overdueExposure += risk?.overdue31Plus ?? 0;
    const dist = normalizeTerritoryPart(cust.district);
    if (dist) entry.districts.add(dist);
    entry.customers.push(cust);

    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      entry.history[i] += Math.max(0, prevRev * (1 - t) + custRev * t);
    }

    if (custRev <= 0) continue;

    // Distribute custRev across therapeutic divisions with exact integer reconciliation
    const custInvoices = invByCustomer.get(cust.id) || [];
    const itemMix = new Map<string, number>();
    let itemSum = 0;

    for (const inv of custInvoices) {
      for (const item of inv.items || []) {
        const prod = productByBrand.get((item.productName || '').trim().toLowerCase());
        const div = normalizeTherapeuticDivision(prod?.segment) ?? 'General';
        const amt =
          Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
        if (amt > 0) {
          itemMix.set(div, (itemMix.get(div) ?? 0) + amt);
          itemSum += amt;
        }
      }
    }

    const divPairs: { div: string; raw: number }[] = [];
    if (itemSum > 0) {
      itemMix.forEach((amt, div) => {
        divPairs.push({ div, raw: (amt / itemSum) * custRev });
      });
    } else {
      const taggedDivs = extractCustomerDivisions(cust);
      if (taggedDivs.length > 0) {
        const share = custRev / taggedDivs.length;
        taggedDivs.forEach((div) => divPairs.push({ div, raw: share }));
      } else {
        divPairs.push({ div: 'General', raw: custRev });
      }
    }

    const roundedPairs = divPairs.map((p) => ({ div: p.div, amt: Math.round(p.raw) }));
    const roundedTotal = roundedPairs.reduce((s, p) => s + p.amt, 0);
    if (roundedPairs.length > 0 && roundedTotal !== custRev) {
      roundedPairs.sort((a, b) => b.amt - a.amt);
      roundedPairs[0].amt = Math.max(0, roundedPairs[0].amt + (custRev - roundedTotal));
    }

    for (const { div, amt } of roundedPairs) {
      if (amt <= 0) continue;
      entry.divisions[div] = (entry.divisions[div] ?? 0) + amt;
      activeDivisionsSet.add(div);
    }
  }

  const orderedDivisions = PCD_THERAPEUTIC_DIVISIONS.filter((d) =>
    activeDivisionsSet.has(d),
  );
  Array.from(activeDivisionsSet).forEach((d) => {
    if (!orderedDivisions.includes(d as any)) orderedDivisions.push(d as any);
  });

  const rows: StateDivisionSummaryRow[] = Array.from(stateMap.entries())
    .map(([state, d]) => {
      const target =
        monthlyTarget && monthlyTarget > 0 && fullBaseline > 0
          ? Math.round(monthlyTarget * (d.prevRevenue / fullBaseline))
          : Math.round((d.prevRevenue || d.revenue) * 1.1);
      const achievementPct = target > 0 ? (d.revenue / target) * 100 : 0;
      const growthPct =
        d.prevRevenue > 0 ? ((d.revenue - d.prevRevenue) / d.prevRevenue) * 100 : 0;
      const aov = d.activeCount > 0 ? d.revenue / d.activeCount : 0;

      return {
        state,
        revenue: d.revenue,
        prevRevenue: d.prevRevenue,
        target,
        achievementPct,
        growthPct,
        customersCount: d.customersCount,
        activeCount: d.activeCount,
        monopolyCount: d.monopolyCount,
        overdueExposure: d.overdueExposure,
        aov,
        districts: Array.from(d.districts).sort(),
        divisions: d.divisions,
        history: d.history,
        customers: d.customers,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.customersCount - a.customersCount);

  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);

  return {
    states: rows,
    divisions: orderedDivisions,
    totalRevenue,
  };
}

export interface ExecutiveLeaderboardRow {
  rank: number;
  initials: string;
  name: string;
  territoryDesk: string;
  revenue: number;
  quota: number;
  vsTargetPct: number | null;
  activeAccounts: number;
  totalAccounts: number;
  touchpoints30d: number;
  conversionPct: number;
}

export function computeExecutiveLeaderboard(params: {
  customers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  remarks: Remark[];
  monthlyTarget: number;
  now?: Date;
}): ExecutiveLeaderboardRow[] {
  const { customers, sales, invoices, remarks, monthlyTarget, now = new Date() } = params;
  const quotas = getExecutiveQuotas();
  const cutoff30dMs = now.getTime() - 30 * DAY_MS;

  const custById = new Map<string, Customer>();
  customers.forEach((c) => custById.set(c.id, c));

  const execMap = new Map<
    string,
    {
      name: string;
      states: Set<string>;
      revenue: number;
      baseline: number;
      activeAccounts: number;
      totalAccounts: number;
      touchpoints30d: number;
    }
  >();

  let totalPortfolioBaseline = 0;

  for (const c of customers) {
    const owner = extractOwnerTag(c.tags) || 'Unassigned';
    if (!execMap.has(owner)) {
      execMap.set(owner, {
        name: owner,
        states: new Set(),
        revenue: 0,
        baseline: 0,
        activeAccounts: 0,
        totalAccounts: 0,
        touchpoints30d: 0,
      });
    }
    const row = execMap.get(owner)!;
    const rev = Number(c.salesThisMonth) || 0;
    const base = Number(c.avg6MoSales) || 0;
    row.revenue += rev;
    row.baseline += base;
    totalPortfolioBaseline += base;
    row.totalAccounts += 1;
    if (rev > 0) row.activeAccounts += 1;
    const st = normalizeTerritoryPart(c.state);
    if (st) row.states.add(st);
  }

  for (const r of remarks) {
    const cust = custById.get(r.customerId);
    if (!cust) continue;
    const ms = new Date(r.timestamp).getTime();
    if (Number.isNaN(ms) || ms < cutoff30dMs) continue;
    const parsed = parseActivityRemark(r);
    if (parsed.channel === 'Note') continue;
    const owner = parsed.execName || extractOwnerTag(cust.tags) || 'Unassigned';
    const row = execMap.get(owner);
    if (row) row.touchpoints30d += 1;
  }

  // Fallback check if invoices exist without matching salesThisMonth on customer
  if (customers.every((c) => (Number(c.salesThisMonth) || 0) === 0)) {
    const orders = buildReconciledOrders(sales, invoices);
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    for (const o of orders) {
      if (o.dateObj.getFullYear() === curYear && o.dateObj.getMonth() === curMonth) {
        const cust = custById.get(o.customerId);
        if (!cust) continue;
        const owner = extractOwnerTag(cust.tags) || 'Unassigned';
        const row = execMap.get(owner);
        if (row) row.revenue += o.amount;
      }
    }
  }

  const rows = Array.from(execMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.totalAccounts - a.totalAccounts)
    .map((row, idx) => {
      const initials = row.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'UN';
      const allocatedQuota =
        quotas[row.name] ||
        (totalPortfolioBaseline > 0
          ? Math.round(monthlyTarget * (row.baseline / totalPortfolioBaseline))
          : 0);
      const vsTargetPct =
        allocatedQuota > 0
          ? Math.round(((row.revenue - allocatedQuota) / allocatedQuota) * 1000) / 10
          : null;
      const conversionPct =
        row.totalAccounts > 0
          ? Math.round((row.activeAccounts / row.totalAccounts) * 1000) / 10
          : 0;
      const statesList = Array.from(row.states);
      const territoryDesk =
        statesList.length > 0
          ? statesList.slice(0, 2).join(', ') +
            (statesList.length > 2 ? ` +${statesList.length - 2}` : '')
          : 'Pan-India Desk';

      return {
        rank: idx + 1,
        initials,
        name: row.name,
        territoryDesk,
        revenue: Math.round(row.revenue),
        quota: allocatedQuota,
        vsTargetPct,
        activeAccounts: row.activeAccounts,
        totalAccounts: row.totalAccounts,
        touchpoints30d: row.touchpoints30d,
        conversionPct,
      };
    });

  return rows;
}

export interface OnboardingStage {
  id: 'lead' | 'sample' | 'monopoly' | 'dispatch';
  name: string;
  count: number;
  value: number;
  color: string;
  barColor: string;
}

export interface PcdLossDriverRow {
  reason: (typeof PCD_LOSS_DRIVER_LABELS)[number];
  count: number;
  color: string;
}

export interface PcdPipelineAndDriversResult {
  onboardingStages: OnboardingStage[];
  repeatOrdersCount: number;
  repeatOrdersRevenue: number;
  repeatPartnersCount: number;
  openQuotesCount: number;
  lossDrivers: PcdLossDriverRow[];
  totalDropSignals: number;
}

export function computePcdPipelineAndDrivers(params: {
  customers: Customer[];
  periodOrders: ReconciledOrderRecord[];
  quotes: Quote[];
  remarks: Remark[];
}): PcdPipelineAndDriversResult {
  const { customers, periodOrders, quotes, remarks } = params;

  const custIds = new Set(customers.map((c) => c.id));
  const activeQuotes = quotes.filter(
    (q) => custIds.has(q.customerId) && q.status !== 'Cancelled',
  );

  // Separate Repeat Partner Orders vs New Franchise Onboarding
  const repeatOrderCustomerIds = new Set<string>();
  let repeatOrdersRevenue = 0;
  for (const o of periodOrders) {
    repeatOrderCustomerIds.add(o.customerId);
    repeatOrdersRevenue += o.amount;
  }

  // New Franchise Onboarding stages grounded in live CRM attributes
  const dispatchedMonopoly = customers.filter(
    (c) =>
      c.monopolyStatus === 'Monopoly' &&
      ((Number(c.salesThisMonth) || 0) > 0 || (Number(c.totalSales) || 0) > 0),
  );
  const monopolyReserved = customers.filter((c) => c.monopolyStatus === 'Monopoly');
  const sampleOrQuoteCustomers = customers.filter((c) => {
    if (c.monopolyStatus === 'Monopoly') return true;
    const hasQuote = activeQuotes.some((q) => q.customerId === c.id);
    const hasSampleRemark = remarks.some(
      (r) => r.customerId === c.id && /sample|rate card|kit|scheme/i.test(r.remark),
    );
    return hasQuote || hasSampleRemark;
  });
  const activePipelineLeads = customers.filter((c) => c.tier !== 'Dead');

  const dispatchCount = dispatchedMonopoly.length;
  const monopolyCount = Math.max(dispatchCount, monopolyReserved.length);
  const sampleCount = Math.max(monopolyCount, sampleOrQuoteCustomers.length);
  const leadCount = Math.max(sampleCount, activePipelineLeads.length);

  const avgOrderEstimate =
    customers.length > 0
      ? customers.reduce((s, c) => s + (Number(c.avg6MoSales) || 0), 0) / customers.length
      : 150000;

  const dispatchValue = dispatchedMonopoly.reduce(
    (s, c) => s + (Number(c.salesThisMonth) || Number(c.avg6MoSales) || 0),
    0,
  );
  const monopolyValue = monopolyReserved.reduce(
    (s, c) => s + (Number(c.salesThisMonth) || Number(c.avg6MoSales) || avgOrderEstimate),
    0,
  );
  const sampleValue = sampleOrQuoteCustomers.reduce(
    (s, c) => s + (Number(c.avg6MoSales) || avgOrderEstimate),
    0,
  );
  const leadValue = activePipelineLeads.reduce(
    (s, c) => s + (Number(c.avg6MoSales) || avgOrderEstimate),
    0,
  );

  const onboardingStages: OnboardingStage[] = [
    {
      id: 'lead',
      name: 'Lead',
      count: leadCount,
      value: Math.round(leadValue),
      color: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200',
      barColor: 'bg-indigo-400 dark:bg-indigo-600',
    },
    {
      id: 'sample',
      name: 'Sample Kit Sent',
      count: sampleCount,
      value: Math.round(sampleValue),
      color: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
      barColor: 'bg-blue-500 dark:bg-blue-600',
    },
    {
      id: 'monopoly',
      name: 'Monopoly Reserved',
      count: monopolyCount,
      value: Math.round(monopolyValue),
      color: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
      barColor: 'bg-amber-500 dark:bg-amber-600',
    },
    {
      id: 'dispatch',
      name: 'First Dispatch',
      count: dispatchCount,
      value: Math.round(dispatchValue),
      color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
      barColor: 'bg-emerald-500 dark:bg-emerald-600',
    },
  ];

  // PCD Loss & Drop Drivers aggregated from live customer flags, GapReason tags & remarks
  const counts: Record<(typeof PCD_LOSS_DRIVER_LABELS)[number], number> = {
    'Net Rate / Margin Gap': 0,
    'Molecule / SKU Stockout': 0,
    'Credit Limit Hold': 0,
    'Competitor Scheme Offer': 0,
    'Short Expiry Concern': 0,
  };

  for (const c of customers) {
    const gapReasons = extractGapReasons(c.tags);
    const hasCreditHold =
      c.flag === 'Red' ||
      (c.tags || []).some((t) => t.toLowerCase().includes('credit hold'));
    if (hasCreditHold) {
      counts['Credit Limit Hold'] += 1;
    }

    for (const reason of Object.values(gapReasons)) {
      if (/credit/i.test(reason)) counts['Credit Limit Hold'] += 1;
      else if (/competitor/i.test(reason)) counts['Competitor Scheme Offer'] += 1;
      else if (/stock|excess/i.test(reason)) counts['Molecule / SKU Stockout'] += 1;
      else if (/rate|margin/i.test(reason)) counts['Net Rate / Margin Gap'] += 1;
      else if (/expiry|season/i.test(reason)) counts['Short Expiry Concern'] += 1;
    }

    if ((c.daysSinceLastOrder || 0) > 60 && !hasCreditHold) {
      counts['Net Rate / Margin Gap'] += 1;
    }
    if ((c.tags || []).some((t) => /dl expiry/i.test(t))) {
      counts['Short Expiry Concern'] += 1;
    }
  }

  for (const r of remarks) {
    if (!custIds.has(r.customerId)) continue;
    const text = r.remark.toLowerCase();
    if (/competitor|higher credit|switch/i.test(text)) {
      counts['Competitor Scheme Offer'] += 1;
    }
    if (/rate|margin|ptr|pts|discount/i.test(text) && /gap|high|low|match/i.test(text)) {
      counts['Net Rate / Margin Gap'] += 1;
    }
    if (/stockout|shortage|unavailable|out of stock/i.test(text)) {
      counts['Molecule / SKU Stockout'] += 1;
    }
    if (/expiry|near expiry|batch/i.test(text)) {
      counts['Short Expiry Concern'] += 1;
    }
  }

  const DRIVER_COLORS: Record<(typeof PCD_LOSS_DRIVER_LABELS)[number], string> = {
    'Net Rate / Margin Gap': '#EF4444',
    'Molecule / SKU Stockout': '#F97316',
    'Credit Limit Hold': '#F59E0B',
    'Competitor Scheme Offer': '#6366F1',
    'Short Expiry Concern': '#EC4899',
  };

  const lossDrivers: PcdLossDriverRow[] = PCD_LOSS_DRIVER_LABELS.map((reason) => ({
    reason,
    count: counts[reason],
    color: DRIVER_COLORS[reason],
  })).sort((a, b) => b.count - a.count);

  const totalDropSignals = lossDrivers.reduce((s, d) => s + d.count, 0);

  return {
    onboardingStages,
    repeatOrdersCount: periodOrders.length,
    repeatOrdersRevenue: Math.round(repeatOrdersRevenue),
    repeatPartnersCount: repeatOrderCustomerIds.size,
    openQuotesCount: activeQuotes.length,
    lossDrivers,
    totalDropSignals,
  };
}

export interface HealthBadgeInfo {
  label: 'Critical' | 'Fair' | 'Healthy';
  tone: 'critical' | 'warning' | 'healthy';
  strokeColor: string;
  pillClasses: string;
  textColorClass: string;
}

export function getHealthBadgeStatus(score: number): HealthBadgeInfo {
  if (score < 50) {
    return {
      label: 'Critical',
      tone: 'critical',
      strokeColor: '#ef4444',
      pillClasses:
        'bg-red-50 border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-300',
      textColorClass: 'text-red-600 dark:text-red-400',
    };
  }
  if (score < 75) {
    return {
      label: 'Fair',
      tone: 'warning',
      strokeColor: '#f59e0b',
      pillClasses:
        'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800/50 dark:text-amber-300',
      textColorClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  return {
    label: 'Healthy',
    tone: 'healthy',
    strokeColor: '#10b981',
    pillClasses:
      'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800/50 dark:text-emerald-300',
    textColorClass: 'text-emerald-600 dark:text-emerald-400',
  };
}
