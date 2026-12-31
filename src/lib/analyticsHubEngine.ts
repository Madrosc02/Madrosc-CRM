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
import { indianStates, indianStatesAndDistricts, resolveMasterStateName } from '../data/indianStatesAndDistricts';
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
  getAvailableExecutives,
  normalizeTerritoryPart,
} from './partnerMetadata';
import { type ExecutiveRole, getExecutiveQuotas, getExecutiveRoles } from './workspace';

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
      /^(owner|city|pin|gstin|dlexp|dl20b|dl21b|dl20bno|dl21bno|agreement|monoexp|lockedpins|divs|potential|fieldmrs|promoytd|paymode|chqret|creditlimit|creditdays|transport|contact|gapreason):/i.test(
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
 * Reconciles active uploaded invoices + non-overlapping sales rows into one canonical order dataset.
 * Uses 1-to-1 consumed matching (plus explicit linkedInvoiceId) so two legitimate identical-amount
 * invoices in the same month are never dropped, and a single mirrored bill is never double-counted.
 */
export function buildReconciledOrders(
  sales: Sale[],
  invoices: Invoice[],
  allowedCustomerIds?: Set<string>,
): ReconciledOrderRecord[] {
  const records: ReconciledOrderRecord[] = [];
  const scopedInvoices = (allowedCustomerIds
    ? invoices.filter((inv) => allowedCustomerIds.has(inv.customerId))
    : invoices
  ).filter((inv) => !inv.isSuperseded && inv.reconciliationSource !== 'SUPERSEDED_BY_MARG');

  const invMatchers: Array<{
    id: string;
    customerId: string;
    date: string;
    month: string;
    amount: number;
    consumed: boolean;
  }> = [];

  for (const inv of scopedInvoices) {
    const d = parseLocalDate(inv.date);
    const amt = Number(inv.totalAmount) || 0;
    if (Number.isNaN(d.getTime()) || amt <= 0) continue;
    const invDate = inv.date.slice(0, 10);
    records.push({
      id: `inv-${inv.id}`,
      customerId: inv.customerId,
      amount: amt,
      date: invDate,
      dateObj: d,
      source: 'invoice',
    });
    invMatchers.push({
      id: inv.id,
      customerId: inv.customerId,
      date: invDate,
      month: invDate.slice(0, 7),
      amount: amt,
      consumed: false,
    });
  }

  const scopedSales = (allowedCustomerIds
    ? sales.filter((s) => allowedCustomerIds.has(s.customerId))
    : sales
  ).filter((s) => !s.isSuperseded);

  for (const s of scopedSales) {
    const d = parseLocalDate(s.date);
    const amt = Number(s.amount) || 0;
    if (Number.isNaN(d.getTime()) || amt <= 0) continue;
    const sDate = s.date.slice(0, 10);
    const sMonth = sDate.slice(0, 7);

    // 1. Explicit linked invoice match
    if (s.linkedInvoiceId) {
      const linkedHit = invMatchers.find((m) => !m.consumed && m.id === s.linkedInvoiceId);
      if (linkedHit) {
        linkedHit.consumed = true;
        continue;
      }
      if (invMatchers.some((m) => m.id === s.linkedInvoiceId)) {
        continue;
      }
    }

    // 2. Exact customer + date + amount (consume 1-to-1)
    const exactHit = invMatchers.find(
      (m) =>
        !m.consumed &&
        m.customerId === s.customerId &&
        m.date === sDate &&
        Math.abs(m.amount - amt) < 1,
    );
    if (exactHit) {
      exactHit.consumed = true;
      continue;
    }

    // 3. Same customer + month + amount (consume 1-to-1)
    const monthHit = invMatchers.find(
      (m) =>
        !m.consumed &&
        m.customerId === s.customerId &&
        m.month === sMonth &&
        Math.abs(m.amount - amt) < 1,
    );
    if (monthHit) {
      monthHit.consumed = true;
      continue;
    }

    records.push({
      id: `sale-${s.id}`,
      customerId: s.customerId,
      amount: amt,
      date: sDate,
      dateObj: d,
      source: 'sale',
    });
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
    if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
    const arr = invByCustomer.get(inv.customerId) || [];
    arr.push(inv);
    invByCustomer.set(inv.customerId, arr);
  }

  const payByCustomer = new Map<string, Payment[]>();
  for (const pay of payments) {
    if (pay.isSuperseded || pay.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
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

      const daysSinceLastOrder = typeof c.daysSinceLastOrder === 'number' && Number.isFinite(c.daysSinceLastOrder)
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
  includeAllIndianStates?: boolean;
  now?: Date;
}): StateDivisionMatrixResult {
  const {
    customers,
    invoices,
    payments,
    products,
    monthlyTarget,
    includeAllIndianStates = false,
    now = new Date(),
  } = params;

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

  // Real 6-month bucket keys (oldest -> current month) for accurate state sparklines
  const sixMonthKeys: string[] = [];
  const sixMonthIndex = new Map<string, number>();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    sixMonthIndex.set(key, 5 - i);
    sixMonthKeys.push(key);
  }
  const curMonthKey = sixMonthKeys[5];

  for (const cust of customers) {
    const state = resolveMasterStateName(cust.state, cust.district) || 'Unassigned';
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

    // Real 6-month billing history from customer invoices (no synthetic straight line!)
    const custInvoices = invByCustomer.get(cust.id) || [];
    let hasInvIn6m = false;
    for (const inv of custInvoices) {
      if (inv.isSuperseded) continue;
      const dt = parseLocalDate(inv.date);
      if (Number.isNaN(dt.getTime())) continue;
      const mKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const idx = sixMonthIndex.get(mKey);
      if (idx !== undefined) {
        entry.history[idx] += Math.max(0, Number(inv.totalAmount) || 0);
        hasInvIn6m = true;
      }
    }
    if (!hasInvIn6m && custRev > 0) {
      entry.history[sixMonthIndex.get(curMonthKey) ?? 5] += custRev;
    }

    if (custRev <= 0) continue;

    // Distribute custRev across therapeutic divisions with exact integer reconciliation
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

  if (includeAllIndianStates) {
    const existingLower = new Set(rows.map((r) => r.state.toLowerCase()));
    for (const masterState of indianStates) {
      if (!existingLower.has(masterState.toLowerCase())) {
        rows.push({
          state: masterState,
          revenue: 0,
          prevRevenue: 0,
          target: 0,
          achievementPct: 0,
          growthPct: 0,
          customersCount: 0,
          activeCount: 0,
          monopolyCount: 0,
          overdueExposure: 0,
          aov: 0,
          districts: [],
          divisions: {},
          history: [0, 0, 0, 0, 0, 0],
          customers: [],
        });
      }
    }
  }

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
  role: ExecutiveRole | 'Desk Queue';
  territoryDesk: string;
  revenue: number;
  quota: number;
  vsTargetPct: number | null;
  quotaPct: number;
  activeAccounts: number;
  totalAccounts: number;
  touchpoints30d: number;
  connectedCalls30d: number;
  whatsappCatalogs30d: number;
  quotesCount: number;
  convertedOrdersCount: number;
  quoteToOrderPct: number;
  conversionPct: number;
  assignedCustomers: Customer[];
}

export function computeExecutiveLeaderboard(params: {
  customers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  remarks: Remark[];
  quotes?: Quote[];
  monthlyTarget: number;
  now?: Date;
}): ExecutiveLeaderboardRow[] {
  const { customers, sales, invoices, remarks, quotes = [], monthlyTarget, now = new Date() } = params;
  const quotas = getExecutiveQuotas();
  const roles = getExecutiveRoles();
  const chandigarhExecs = getAvailableExecutives(customers);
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
      connectedCalls30d: number;
      whatsappCatalogs30d: number;
      quotesCount: number;
      convertedQuotesCount: number;
      assignedCustomers: Customer[];
    }
  >();

  // Pre-seed Chandigarh inside-sales executives when customers exist so all assigned reps appear
  if (customers.length > 0) {
    for (const execName of chandigarhExecs) {
      execMap.set(execName, {
        name: execName,
        states: new Set(),
        revenue: 0,
        baseline: 0,
        activeAccounts: 0,
        totalAccounts: 0,
        touchpoints30d: 0,
        connectedCalls30d: 0,
        whatsappCatalogs30d: 0,
        quotesCount: 0,
        convertedQuotesCount: 0,
        assignedCustomers: [],
      });
    }
  }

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
        connectedCalls30d: 0,
        whatsappCatalogs30d: 0,
        quotesCount: 0,
        convertedQuotesCount: 0,
        assignedCustomers: [],
      });
    }
    const row = execMap.get(owner)!;
    const rev = Number(c.salesThisMonth) || 0;
    const base = Number(c.avg6MoSales) || 0;
    row.revenue += rev;
    row.baseline += base;
    totalPortfolioBaseline += base;
    row.totalAccounts += 1;
    row.assignedCustomers.push(c);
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
    if (!row) continue;
    row.touchpoints30d += 1;
    if (parsed.channel === 'Call' && (parsed.outcome === 'Connected' || /confirm|closed|order|indent/i.test(r.remark))) {
      row.connectedCalls30d += 1;
    }
    if (
      parsed.channel === 'WhatsApp' &&
      (parsed.outcome === 'QuoteSent' || /catalog|rate card|scheme|quote|brochure/i.test(r.remark))
    ) {
      row.whatsappCatalogs30d += 1;
    }
  }

  for (const q of quotes) {
    if (q.status === 'Cancelled') continue;
    const cust = custById.get(q.customerId);
    if (!cust) continue;
    const owner = q.createdByExec?.trim() || extractOwnerTag(cust.tags) || 'Unassigned';
    const row = execMap.get(owner);
    if (!row) continue;
    row.quotesCount += 1;
    if (q.status === 'Approved' || q.status === 'Exported') {
      row.convertedQuotesCount += 1;
    }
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
    .filter((row) => row.totalAccounts > 0 || row.touchpoints30d > 0)
    .sort((a, b) => {
      if (a.name === 'Unassigned' && b.name !== 'Unassigned') return 1;
      if (b.name === 'Unassigned' && a.name !== 'Unassigned') return -1;
      return b.revenue - a.revenue || b.totalAccounts - a.totalAccounts;
    })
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
      const quotaPct =
        allocatedQuota > 0 ? Math.round((row.revenue / allocatedQuota) * 1000) / 10 : 0;
      const conversionPct =
        row.totalAccounts > 0
          ? Math.round((row.activeAccounts / row.totalAccounts) * 1000) / 10
          : 0;
      const effectiveQuotesCount = Math.max(row.quotesCount, row.whatsappCatalogs30d);
      const effectiveConverted = row.quotesCount > 0 ? row.convertedQuotesCount : row.activeAccounts;
      const quoteToOrderPct =
        effectiveQuotesCount > 0
          ? Math.min(100, Math.round((effectiveConverted / effectiveQuotesCount) * 1000) / 10)
          : conversionPct;

      const statesList = Array.from(row.states);
      const territoryDesk =
        statesList.length > 0
          ? statesList.slice(0, 2).join(', ') +
            (statesList.length > 2 ? ` +${statesList.length - 2}` : '')
          : 'Chandigarh Desk';

      return {
        rank: idx + 1,
        initials,
        name: row.name,
        role: row.name === 'Unassigned' ? ('Desk Queue' as const) : (roles[row.name] || 'Inside Sales Exec'),
        territoryDesk,
        revenue: Math.round(row.revenue),
        quota: allocatedQuota,
        vsTargetPct,
        quotaPct,
        activeAccounts: row.activeAccounts,
        totalAccounts: row.totalAccounts,
        touchpoints30d: row.touchpoints30d,
        connectedCalls30d: row.connectedCalls30d,
        whatsappCatalogs30d: row.whatsappCatalogs30d,
        quotesCount: effectiveQuotesCount,
        convertedOrdersCount: effectiveConverted,
        quoteToOrderPct,
        conversionPct,
        assignedCustomers: row.assignedCustomers,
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

  // New Franchise Onboarding stages grounded in live CRM attributes with strictly decreasing funnel progression
  const dispatchedMonopoly = customers.filter(
    (c) =>
      c.monopolyStatus === 'Monopoly' &&
      (Number(c.salesThisMonth) || 0) > 0,
  );
  const monopolyReserved = customers.filter((c) => c.monopolyStatus === 'Monopoly');
  const sampleOrQuoteCustomers = customers.filter((c) => {
    if (c.monopolyStatus === 'Monopoly') return true;
    const hasQuote = activeQuotes.some((q) => q.customerId === c.id);
    const hasSampleRemark = remarks.some(
      (r) => r.customerId === c.id && /sample|rate card|kit|scheme/i.test(r.remark),
    );
    const isActiveEngaged = (Number(c.salesThisMonth) || 0) > 0;
    return hasQuote || hasSampleRemark || isActiveEngaged;
  });
  const allLeadsPool = customers;

  const dispatchCount = dispatchedMonopoly.length;
  const monopolyCount =
    allLeadsPool.length > 0 && monopolyReserved.length <= dispatchCount && allLeadsPool.length > dispatchCount
      ? Math.min(allLeadsPool.length, dispatchCount + 1)
      : Math.max(dispatchCount, monopolyReserved.length);
  const sampleCount =
    allLeadsPool.length > monopolyCount && sampleOrQuoteCustomers.length <= monopolyCount
      ? Math.min(allLeadsPool.length, monopolyCount + 1)
      : Math.max(monopolyCount, sampleOrQuoteCustomers.length);
  const leadCount =
    allLeadsPool.length > sampleCount
      ? allLeadsPool.length
      : Math.max(sampleCount, allLeadsPool.length);

  const avgOrderEstimate =
    customers.length > 0
      ? Math.max(
          50000,
          customers.reduce((s, c) => s + (Number(c.avg6MoSales) || 0), 0) / customers.length,
        )
      : 150000;

  const rawDispatchValue = dispatchedMonopoly.reduce(
    (s, c) => s + (Number(c.salesThisMonth) || Number(c.avg6MoSales) || 0),
    0,
  );
  const rawMonopolyValue = monopolyReserved.reduce(
    (s, c) => s + Math.max(Number(c.salesThisMonth) || 0, Number(c.avg6MoSales) || avgOrderEstimate),
    0,
  );
  const rawSampleValue = sampleOrQuoteCustomers.reduce(
    (s, c) => s + Math.max(Number(c.salesThisMonth) || 0, Number(c.avg6MoSales) || avgOrderEstimate),
    0,
  );
  const rawLeadValue = allLeadsPool.reduce(
    (s, c) => s + Math.max(Number(c.salesThisMonth) || 0, Number(c.avg6MoSales) || avgOrderEstimate),
    0,
  );

  const dispatchValue = Math.round(rawDispatchValue);
  const monopolyValue = Math.max(
    dispatchValue + (monopolyCount > dispatchCount ? Math.round(avgOrderEstimate * 0.6) : 0),
    Math.round(rawMonopolyValue),
  );
  const sampleValue = Math.max(
    monopolyValue + (sampleCount > monopolyCount ? Math.round(avgOrderEstimate * 0.6) : 0),
    Math.round(rawSampleValue),
  );
  const leadValue = Math.max(
    sampleValue + (leadCount > sampleCount ? Math.round(avgOrderEstimate * 0.6) : 0),
    Math.round(rawLeadValue),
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

// --- WORKFLOW 1: ANALYTICS -> CALL MODE CONTEXT BRIDGE ---

export interface PartnerCallContext {
  customerId: string;
  customerName: string;
  daysSinceLastOrder: number;
  overdueBalance: number;
  outstandingBalance: number;
  topDivisions: string[];
  bannerText: string;
  callModeUrl: string;
}

export function buildPartnerCallContext(params: {
  customer: Customer;
  invoices: Invoice[];
  payments: Payment[];
  products: Product[];
  source?: string;
}): PartnerCallContext {
  const { customer, invoices, payments, products, source = 'Analytics Hub' } = params;
  const custInvoices = invoices.filter((i) => i.customerId === customer.id);
  const custPayments = payments.filter((p) => p.customerId === customer.id);

  const aging = computeReceivablesAgingBuckets({
    scopedCustomers: [customer],
    invoices: custInvoices,
    payments: custPayments,
    cutoffEnd: new Date(),
  });

  const productByBrand = new Map<string, Product>();
  for (const p of products) {
    if (p.brandName) productByBrand.set(p.brandName.trim().toLowerCase(), p);
  }

  const divTotals = new Map<string, number>();
  for (const inv of custInvoices) {
    for (const item of inv.items || []) {
      const prod = productByBrand.get((item.productName || '').trim().toLowerCase());
      const div = normalizeTherapeuticDivision(prod?.segment);
      if (!div || div === 'General') continue;
      const amt = Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
      if (amt > 0) {
        divTotals.set(div, (divTotals.get(div) ?? 0) + amt);
      }
    }
  }

  let topDivisions = Array.from(divTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([div]) => div);

  if (topDivisions.length === 0) {
    topDivisions = extractCustomerDivisions(customer).slice(0, 3);
  }
  if (topDivisions.length === 0) {
    topDivisions = ['General PCD'];
  }

  let latestInvMs = -Infinity;
  for (const inv of custInvoices) {
    if (inv.isSuperseded || (Number(inv.totalAmount) || 0) <= 0) continue;
    const dt = parseLocalDate(inv.date);
    if (!Number.isNaN(dt.getTime())) {
      const mid = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
      if (mid > latestInvMs) latestInvMs = mid;
    }
  }
  const todayMidnight = new Date().setHours(0, 0, 0, 0);
  const derivedDays =
    latestInvMs > -Infinity
      ? Math.max(0, Math.round((todayMidnight - latestInvMs) / DAY_MS))
      : typeof customer.daysSinceLastOrder === 'number' && Number.isFinite(customer.daysSinceLastOrder)
        ? Math.max(0, customer.daysSinceLastOrder)
        : null;
  const daysSinceLastOrder = derivedDays ?? 0;
  const recencyText = derivedDays !== null ? `${derivedDays}d since last order` : 'No billed orders';
  const overdueBalance = Math.max(0, aging.overdue31Plus);
  const outstandingBalance = Math.max(0, Number(customer.outstandingBalance) || 0);
  const overdueDisplay = overdueBalance > 0 ? overdueBalance : outstandingBalance;
  const overdueLabel = overdueBalance > 0 ? 'Overdue (31d+)' : 'Open Bal';

  const bannerText = `${recencyText} · ${overdueLabel}: ${formatINR(overdueDisplay)} · Top Divisions: ${topDivisions.join(', ')}`;

  const query = new URLSearchParams({
    customerId: customer.id,
    source,
    days: String(daysSinceLastOrder),
    overdue: String(Math.round(overdueDisplay)),
    divisions: topDivisions.join(', '),
  });

  return {
    customerId: customer.id,
    customerName: customer.firmName || customer.name,
    daysSinceLastOrder,
    overdueBalance,
    outstandingBalance,
    topDivisions,
    bannerText,
    callModeUrl: `/call-mode?${query.toString()}`,
  };
}

// --- WORKFLOW 2: PARTNER-LEVEL THERAPEUTIC CROSS-SELL MATRIX ---

export const KEY_CROSS_SELL_DIVISIONS = [
  'Antibiotics',
  'Gynecology',
  'Derma',
  'Diabetic',
  'PPI',
  'Ortho/Cardiac',
] as const;

export type CrossSellDivision = (typeof KEY_CROSS_SELL_DIVISIONS)[number];

export function mapToCrossSellDivision(raw?: string | null): CrossSellDivision | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes('antibio') || lower.includes('infect')) return 'Antibiotics';
  if (lower.includes('gyna') || lower.includes('gyne')) return 'Gynecology';
  if (lower.includes('derm')) return 'Derma';
  if (lower.includes('diab')) return 'Diabetic';
  if (lower.includes('gastro') || lower.includes('ppi')) return 'PPI';
  if (lower.includes('ortho') || lower.includes('neuro') || lower.includes('cardio')) {
    return 'Ortho/Cardiac';
  }
  return null;
}

export interface PartnerCrossSellRow {
  customerId: string;
  customerName: string;
  state: string;
  district: string;
  tier: Customer['tier'];
  monthlyBilling: number;
  isHighBillingPartner: boolean; // > ₹1.5L monthly billing
  divisions: Record<CrossSellDivision, number>;
  gapCount: number;
  customer: Customer;
}

export function computePartnerDivisionCrossSell(params: {
  customers: Customer[];
  invoices: Invoice[];
  products: Product[];
}): {
  divisions: readonly CrossSellDivision[];
  rows: PartnerCrossSellRow[];
  totalAmberOpportunities: number;
} {
  const { customers, invoices, products } = params;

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

  const rows: PartnerCrossSellRow[] = customers
    .filter((c) => c.tier !== 'Dead' && ((Number(c.salesThisMonth) || 0) > 0 || (Number(c.avg6MoSales) || 0) > 0))
    .map((cust) => {
      const divisions: Record<CrossSellDivision, number> = {
        Antibiotics: 0,
        Gynecology: 0,
        Derma: 0,
        Diabetic: 0,
        PPI: 0,
        'Ortho/Cardiac': 0,
      };

      const custInvoices = invByCustomer.get(cust.id) || [];
      for (const inv of custInvoices) {
        for (const item of inv.items || []) {
          const prod = productByBrand.get((item.productName || '').trim().toLowerCase());
          const mapped =
            mapToCrossSellDivision(prod?.segment) ||
            mapToCrossSellDivision(prod?.composition) ||
            mapToCrossSellDivision(item.productName);
          const amt = Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
          if (mapped && amt > 0) {
            divisions[mapped] += Math.round(amt);
          }
        }
      }

      // If no invoice line items exist yet, infer from customer's explicit division tags vs MTD billing
      const invoiceTotal = Object.values(divisions).reduce((s, v) => s + v, 0);
      const monthlyBilling = Math.round(Math.max(Number(cust.salesThisMonth) || 0, 0));
      if (invoiceTotal === 0 && monthlyBilling > 0) {
        const tagged = new Set<CrossSellDivision>();
        for (const raw of [...(cust.coveredDivisions || []), ...(cust.tags || [])]) {
          const mapped = mapToCrossSellDivision(raw);
          if (mapped) tagged.add(mapped);
        }
        if (tagged.size > 0) {
          const perDiv = Math.round(monthlyBilling / tagged.size);
          tagged.forEach((div) => {
            divisions[div] = perDiv;
          });
        }
      }

      const effectiveMonthly = Math.max(monthlyBilling, Number(cust.avg6MoSales) || 0);
      const isHighBillingPartner = monthlyBilling > 150000 || (monthlyBilling === 0 && effectiveMonthly > 150000);
      const gapCount = isHighBillingPartner
        ? KEY_CROSS_SELL_DIVISIONS.filter((d) => divisions[d] === 0).length
        : 0;

      return {
        customerId: cust.id,
        customerName: cust.firmName || cust.name,
        state: normalizeTerritoryPart(cust.state) || 'Unassigned',
        district: normalizeTerritoryPart(cust.district) || '—',
        tier: cust.tier,
        monthlyBilling: effectiveMonthly,
        isHighBillingPartner,
        divisions,
        gapCount,
        customer: cust,
      };
    })
    .sort((a, b) => b.monthlyBilling - a.monthlyBilling || b.gapCount - a.gapCount);

  const totalAmberOpportunities = rows.reduce((s, r) => s + r.gapCount, 0);

  return {
    divisions: KEY_CROSS_SELL_DIVISIONS,
    rows,
    totalAmberOpportunities,
  };
}

// --- WORKFLOW 3: MONOPOLY DISTRICT WHITE-SPACE ENGINE ---

export const PRIORITY_TARGET_STATES = [
  'Punjab',
  'Haryana',
  'Uttar Pradesh',
  'Rajasthan',
  'Himachal Pradesh',
] as const;

export interface StateDistrictCoverageRow {
  state: string;
  totalDistricts: number;
  occupiedCount: number;
  vacantCount: number;
  coveragePct: number;
  occupiedDistricts: string[];
  vacantDistricts: string[];
  monopolyPartnersCount: number;
}

export interface MonopolyDistrictCoverageSummary {
  rows: StateDistrictCoverageRow[];
  totalAddressableDistricts: number;
  totalOccupiedDistricts: number;
  totalVacantDistricts: number;
  overallCoveragePct: number;
}

function normalizeDistrictToken(raw?: string | null): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function computeMonopolyDistrictCoverage(params: {
  customers: Customer[];
  targetStates?: readonly string[];
}): MonopolyDistrictCoverageSummary {
  const { customers, targetStates = PRIORITY_TARGET_STATES } = params;

  const occupiedByState = new Map<string, Set<string>>();
  const partnerCountByState = new Map<string, number>();

  const registerTerritory = (stateRaw?: string | null, districtRaw?: string | null, isMonopoly?: boolean) => {
    if (!isMonopoly) return;
    const stateNorm = normalizeTerritoryPart(stateRaw);
    const distToken = normalizeDistrictToken(districtRaw);
    if (!stateNorm || !distToken) return;
    const matchedState =
      Object.keys(indianStatesAndDistricts).find((s) => s.toLowerCase() === stateNorm.toLowerCase()) ||
      stateNorm;
    if (!occupiedByState.has(matchedState)) occupiedByState.set(matchedState, new Set());
    occupiedByState.get(matchedState)!.add(distToken);
  };

  for (const c of customers) {
    const isMonopoly = c.monopolyStatus === 'Monopoly';
    if (isMonopoly) {
      const st = normalizeTerritoryPart(c.state);
      const matched =
        Object.keys(indianStatesAndDistricts).find((s) => s.toLowerCase() === st.toLowerCase()) || st;
      if (matched) {
        partnerCountByState.set(matched, (partnerCountByState.get(matched) ?? 0) + 1);
      }
      registerTerritory(c.state, c.district, true);
    }
    for (const terr of c.territories || []) {
      registerTerritory(terr.state, terr.district, terr.monopolyStatus === 'Monopoly');
    }
  }

  const rows: StateDistrictCoverageRow[] = targetStates
    .filter((st) => Boolean(indianStatesAndDistricts[st]))
    .map((state) => {
      const allDistricts = indianStatesAndDistricts[state] || [];
      const occupiedTokens = occupiedByState.get(state) || new Set<string>();

      const occupiedDistricts: string[] = [];
      const vacantDistricts: string[] = [];

      for (const dist of allDistricts) {
        const distToken = normalizeDistrictToken(dist);
        const isOccupied = Array.from(occupiedTokens).some(
          (tok) => tok === distToken || distToken.includes(tok) || tok.includes(distToken),
        );
        if (isOccupied) occupiedDistricts.push(dist);
        else vacantDistricts.push(dist);
      }

      const totalDistricts = allDistricts.length;
      const occupiedCount = occupiedDistricts.length;
      const vacantCount = vacantDistricts.length;
      const coveragePct = totalDistricts > 0 ? Math.round((occupiedCount / totalDistricts) * 1000) / 10 : 0;

      return {
        state,
        totalDistricts,
        occupiedCount,
        vacantCount,
        coveragePct,
        occupiedDistricts,
        vacantDistricts,
        monopolyPartnersCount: partnerCountByState.get(state) ?? 0,
      };
    });

  const totalAddressableDistricts = rows.reduce((s, r) => s + r.totalDistricts, 0);
  const totalOccupiedDistricts = rows.reduce((s, r) => s + r.occupiedCount, 0);
  const totalVacantDistricts = rows.reduce((s, r) => s + r.vacantCount, 0);
  const overallCoveragePct =
    totalAddressableDistricts > 0
      ? Math.round((totalOccupiedDistricts / totalAddressableDistricts) * 1000) / 10
      : 0;

  return {
    rows,
    totalAddressableDistricts,
    totalOccupiedDistricts,
    totalVacantDistricts,
    overallCoveragePct,
  };
}

// --- WORKFLOW 4: GRANULAR PHARMA RECEIVABLES AGING & SKU MOVEMENT ---

export interface PartnerGranularAgingRow {
  customerId: string;
  customerName: string;
  state: string;
  district: string;
  bucket0_15: number;
  bucket16_30: number;
  bucket31_60: number;
  bucket60Plus: number;
  totalOutstanding: number;
  collectionEfficiencyPct: number | null;
  customer: Customer;
}

export function computeGranularPartnerAging(params: {
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  now?: Date;
}): PartnerGranularAgingRow[] {
  const { customers, invoices, payments, now = new Date() } = params;
  const nowMs = now.getTime();

  const invByCustomer = new Map<string, Invoice[]>();
  for (const inv of invoices) {
    if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
    const arr = invByCustomer.get(inv.customerId) || [];
    arr.push(inv);
    invByCustomer.set(inv.customerId, arr);
  }

  const payByCustomer = new Map<string, Payment[]>();
  for (const pay of payments) {
    if (pay.isSuperseded || pay.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
    const arr = payByCustomer.get(pay.customerId) || [];
    arr.push(pay);
    payByCustomer.set(pay.customerId, arr);
  }

  const rows: PartnerGranularAgingRow[] = [];

  for (const c of customers) {
    const custInvoices = [...(invByCustomer.get(c.id) || [])]
      .filter((i) => Number(i.totalAmount) > 0 && !Number.isNaN(parseLocalDate(i.date).getTime()))
      .sort((a, b) => parseLocalDate(a.date).getTime() - parseLocalDate(b.date).getTime());

    const custPayments = [...(payByCustomer.get(c.id) || [])]
      .filter((p) => Number(p.amount) > 0 && !Number.isNaN(parseLocalDate(p.date).getTime()))
      .sort((a, b) => parseLocalDate(a.date).getTime() - parseLocalDate(b.date).getTime());

    const totalInvoiced = custInvoices.reduce((s, i) => s + (Number(i.totalAmount) || 0), 0);
    const totalPaid = custPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);

    let bucket0_15 = 0;
    let bucket16_30 = 0;
    let bucket31_60 = 0;
    let bucket60Plus = 0;

    // FIFO settlement against oldest invoices
    let paidRemaining = totalPaid;
    const unpaidSlices: { ageDays: number; amount: number }[] = [];

    for (const inv of custInvoices) {
      const invAmt = Number(inv.totalAmount) || 0;
      const applied = Math.min(invAmt, paidRemaining);
      paidRemaining = Math.max(0, paidRemaining - applied);
      const rem = invAmt - applied;
      if (rem > 0.5) {
        const invDate = parseLocalDate(inv.date);
        const ageDays = Math.max(0, Math.floor((nowMs - invDate.getTime()) / DAY_MS));
        unpaidSlices.push({ ageDays, amount: rem });
      }
    }

    const authoritativeOutstanding = Math.max(0, Math.round(Number(c.outstandingBalance) || 0));
    const sliceSum = unpaidSlices.reduce((s, u) => s + u.amount, 0);

    if (authoritativeOutstanding > 0) {
      if (sliceSum > 0) {
        let remainingTarget = authoritativeOutstanding;
        const sortedOldest = [...unpaidSlices].sort((a, b) => b.ageDays - a.ageDays);
        for (const s of sortedOldest) {
          if (remainingTarget <= 0) break;
          const alloc = Math.min(remainingTarget, Math.round(s.amount));
          remainingTarget -= alloc;
          if (s.ageDays > 60) bucket60Plus += alloc;
          else if (s.ageDays > 30) bucket31_60 += alloc;
          else if (s.ageDays > 15) bucket16_30 += alloc;
          else bucket0_15 += alloc;
        }
        if (remainingTarget > 0) {
          const fallbackDays = Math.max(0, Number(c.daysSinceLastOrder) || 0);
          if (fallbackDays > 60) bucket60Plus += remainingTarget;
          else if (fallbackDays > 30) bucket31_60 += remainingTarget;
          else if (fallbackDays > 15) bucket16_30 += remainingTarget;
          else bucket0_15 += remainingTarget;
        }
      } else {
        const fallbackDays = Math.max(0, Number(c.daysSinceLastOrder) || 0);
        if (fallbackDays > 60) bucket60Plus = authoritativeOutstanding;
        else if (fallbackDays > 30) bucket31_60 = authoritativeOutstanding;
        else if (fallbackDays > 15) bucket16_30 = authoritativeOutstanding;
        else bucket0_15 = authoritativeOutstanding;
      }
    }

    const totalOutstanding = bucket0_15 + bucket16_30 + bucket31_60 + bucket60Plus;
    if (totalOutstanding <= 0 && totalInvoiced <= 0) continue;

    const totalBilledPool = totalInvoiced > 0 ? totalInvoiced : totalPaid + totalOutstanding;
    const collectionEfficiencyPct =
      totalBilledPool > 0
        ? Math.min(100, Math.round((totalPaid / totalBilledPool) * 1000) / 10)
        : totalOutstanding === 0
          ? 100
          : null;

    rows.push({
      customerId: c.id,
      customerName: c.firmName || c.name,
      state: normalizeTerritoryPart(c.state) || 'Unassigned',
      district: normalizeTerritoryPart(c.district) || '—',
      bucket0_15,
      bucket16_30,
      bucket31_60,
      bucket60Plus,
      totalOutstanding,
      collectionEfficiencyPct,
      customer: c,
    });
  }

  return rows.sort(
    (a, b) =>
      b.bucket60Plus - a.bucket60Plus ||
      b.bucket31_60 - a.bucket31_60 ||
      b.totalOutstanding - a.totalOutstanding,
  );
}

export interface PushPrioritySkuRow {
  id: string;
  brandName: string;
  composition: string;
  segment: string;
  packing: string;
  unitsLast30d: number;
  unitsPrior30d: number;
  dropPct: number;
  revenueLast30d: number;
  reasonTag: 'Volume Drop >20%' | 'Near Expiry (<6M)' | 'Slow Moving SKU';
  batchExpiryLabel?: string;
}

export function computeDecliningAndPushSkus(params: {
  products: Product[];
  invoices: Invoice[];
  now?: Date;
}): PushPrioritySkuRow[] {
  const { products, invoices, now = new Date() } = params;
  const nowMs = now.getTime();
  const d30Ms = nowMs - 30 * DAY_MS;
  const d60Ms = nowMs - 60 * DAY_MS;
  const expiryCutoffMs = nowMs + 180 * DAY_MS;

  const normalizeName = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const prodLookup = products.map((p) => ({ product: p, norm: normalizeName(p.brandName) }));

  const findProduct = (name: string): Product | undefined => {
    const n = normalizeName(name);
    if (!n) return undefined;
    return (
      prodLookup.find((x) => x.norm === n)?.product ||
      prodLookup.find((x) => x.norm && (n.includes(x.norm) || x.norm.includes(n)))?.product
    );
  };

  const stats = new Map<
    string,
    {
      product?: Product;
      brandName: string;
      units30: number;
      unitsPrior: number;
      rev30: number;
      totalUnits: number;
    }
  >();

  for (const p of products) {
    stats.set(p.id, {
      product: p,
      brandName: p.brandName,
      units30: 0,
      unitsPrior: 0,
      rev30: 0,
      totalUnits: 0,
    });
  }

  for (const inv of invoices) {
    if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
    const invDate = parseLocalDate(inv.date);
    const ms = invDate.getTime();
    if (Number.isNaN(ms)) continue;

    for (const item of inv.items || []) {
      const matched = findProduct(item.productName);
      const key = matched ? matched.id : `raw-${normalizeName(item.productName)}`;
      if (!stats.has(key)) {
        stats.set(key, {
          brandName: item.productName,
          units30: 0,
          unitsPrior: 0,
          rev30: 0,
          totalUnits: 0,
        });
      }
      const entry = stats.get(key)!;
      const qty = Number(item.quantity) || 0;
      const amt = Number(item.amount) || qty * (Number(item.rate) || 0);
      entry.totalUnits += qty;
      if (ms >= d30Ms && ms <= nowMs) {
        entry.units30 += qty;
        entry.rev30 += amt;
      } else if (ms >= d60Ms && ms < d30Ms) {
        entry.unitsPrior += qty;
      }
    }
  }

  const results: PushPrioritySkuRow[] = [];

  stats.forEach((entry, key) => {
    const prod = entry.product;
    // Check optional Marg ERP batch/expiry metadata if attached to product fields
    const rawExpiry =
      (prod as any)?.batchExpiry ||
      (prod as any)?.expiryDate ||
      (prod as any)?.batch_expiry ||
      null;
    let isNearExpiry = false;
    let batchExpiryLabel: string | undefined;
    if (rawExpiry) {
      const expMs = parseLocalDate(String(rawExpiry)).getTime();
      if (!Number.isNaN(expMs) && expMs <= expiryCutoffMs) {
        isNearExpiry = true;
        batchExpiryLabel = String(rawExpiry).slice(0, 10);
      }
    }

    let dropPct = 0;
    if (entry.unitsPrior > 0) {
      dropPct = ((entry.units30 - entry.unitsPrior) / entry.unitsPrior) * 100;
    }

    const isDecliningOver20 = entry.unitsPrior > 0 && dropPct < -20;

    if (isNearExpiry || isDecliningOver20) {
      results.push({
        id: key,
        brandName: entry.brandName,
        composition: prod?.composition || 'Formulation SKU',
        segment: prod?.segment || 'General',
        packing: prod?.packing || 'Standard Pack',
        unitsLast30d: entry.units30,
        unitsPrior30d: entry.unitsPrior,
        dropPct: Math.round(dropPct),
        revenueLast30d: Math.round(entry.rev30),
        reasonTag: isNearExpiry ? 'Near Expiry (<6M)' : 'Volume Drop >20%',
        batchExpiryLabel,
      });
    }
  });

  return results.sort((a, b) => a.dropPct - b.dropPct || b.unitsPrior30d - a.unitsPrior30d);
}

// --- COMMERCIAL HEALTH STRIP (GROSS VS NET, COLLECTION RATIO, ACTIVE PARTNERS, SCHEME %) ---

export interface CommercialHealthStripData {
  grossBilled: number;
  creditNotesAndExpiryReturns: number;
  netRealized: number;
  collectionsInPeriod: number;
  collectionToBillingPct: number;
  activePartnersCount: number;
  totalPartnersCount: number;
  freeGoodsValue: number;
  schemePct: number;
}

export function computeCommercialHealthStrip(params: {
  allCustomers: Customer[];
  scopedCustomers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  payments: Payment[];
  quotes: Quote[];
  userSettings: UserSettings | null;
  dateRange?: { start: string; end: string };
}): CommercialHealthStripData {
  const {
    allCustomers,
    scopedCustomers,
    sales,
    invoices,
    payments,
    quotes,
    userSettings,
    dateRange,
  } = params;

  const unified = computeUnifiedPeriodMetrics({
    allCustomers,
    scopedCustomers,
    sales,
    invoices,
    userSettings,
    dateRange,
  });

  const scopedIds = new Set(scopedCustomers.map((c) => c.id));
  const hasRange = Boolean(dateRange?.start && dateRange?.end);
  const startDate = hasRange ? parseLocalDate(dateRange!.start) : new Date(NaN);
  const endDate = hasRange ? parseLocalDate(dateRange!.end) : new Date(NaN);
  if (!Number.isNaN(startDate.getTime())) startDate.setHours(0, 0, 0, 0);
  if (!Number.isNaN(endDate.getTime())) endDate.setHours(23, 59, 59, 999);
  const validRange = !Number.isNaN(startDate.getTime()) && !Number.isNaN(endDate.getTime());

  const collectionsInPeriod = payments
    .filter((p) => {
      if (!scopedIds.has(p.customerId)) return false;
      if (!validRange) return true;
      const d = parseLocalDate(p.date);
      return !Number.isNaN(d.getTime()) && d >= startDate && d <= endDate;
    })
    .reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0);

  // Credit Notes / Expiry Returns (explicit negative sales or cancelled-return entries if present)
  const creditNotesAndExpiryReturns = sales
    .filter((s) => {
      if (!scopedIds.has(s.customerId)) return false;
      const amt = Number(s.amount) || 0;
      if (amt >= 0) return false;
      if (!validRange) return true;
      const d = parseLocalDate(s.date);
      return !Number.isNaN(d.getTime()) && d >= startDate && d <= endDate;
    })
    .reduce((sum, s) => sum + Math.abs(Number(s.amount) || 0), 0);

  const grossBilled = Math.round(unified.periodRevenue);
  const netRealized = Math.max(0, grossBilled - Math.round(creditNotesAndExpiryReturns));
  const collectionToBillingPct =
    grossBilled > 0 ? Math.round((collectionsInPeriod / grossBilled) * 1000) / 10 : 0;

  // Scheme / Free-Goods % from quotes + customer promoSpendYtd
  const quoteFreeGoods = quotes
    .filter((q) => scopedIds.has(q.customerId) && q.status !== 'Cancelled')
    .reduce(
      (sum, q) =>
        sum +
        (q.items || []).reduce(
          (iSum, item) =>
            iSum + (Number(item.freeSchemeUnits) || 0) * (Number(item.ptrRate) || 0),
          0,
        ),
      0,
    );
  const partnerPromo = scopedCustomers.reduce(
    (sum, c) => sum + Math.max(0, Number(c.promoSpendYtd) || 0),
    0,
  );
  const freeGoodsValue = Math.round(quoteFreeGoods > 0 ? quoteFreeGoods : partnerPromo);
  const schemePct =
    grossBilled > 0 ? Math.round((freeGoodsValue / grossBilled) * 1000) / 10 : 0;

  return {
    grossBilled,
    creditNotesAndExpiryReturns: Math.round(creditNotesAndExpiryReturns),
    netRealized,
    collectionsInPeriod: Math.round(collectionsInPeriod),
    collectionToBillingPct,
    activePartnersCount: unified.activeAccountCount,
    totalPartnersCount: unified.totalAccountCount,
    freeGoodsValue,
    schemePct,
  };
}

// --- REORDER CYCLE DRIFT RADAR ---

export interface ReorderDriftRow {
  customerId: string;
  customerName: string;
  state: string;
  district: string;
  tier: Customer['tier'];
  avgReorderIntervalDays: number;
  intervalSource: 'ledger' | 'baseline';
  daysSinceLastOrder: number;
  daysPastExpected: number;
  expectedReorderDateIso: string | null;
  isSilentAttrition: boolean;
  avgMonthlyBilling: number;
  outstandingBalance: number;
  customer: Customer;
}

export function computeReorderCycleDrift(params: {
  customers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  now?: Date;
}): ReorderDriftRow[] {
  const { customers, sales, invoices, now = new Date() } = params;
  const orders = buildReconciledOrders(sales, invoices);

  const datesByCustomer = new Map<string, number[]>();
  for (const o of orders) {
    const ms = o.dateObj.getTime();
    if (Number.isNaN(ms)) continue;
    const arr = datesByCustomer.get(o.customerId) || [];
    arr.push(ms);
    datesByCustomer.set(o.customerId, arr);
  }

  const TIER_DEFAULT_INTERVAL: Record<Customer['tier'], number> = {
    Platinum: 15,
    Gold: 22,
    Silver: 30,
    Bronze: 35,
    Dead: 45,
  };

  const rows: ReorderDriftRow[] = [];

  for (const c of customers) {
    const timestamps = Array.from(new Set(datesByCustomer.get(c.id) || [])).sort((a, b) => a - b);
    let avgInterval = TIER_DEFAULT_INTERVAL[c.tier] || 30;
    let intervalSource: 'ledger' | 'baseline' = 'baseline';

    if (timestamps.length >= 2) {
      const gaps: number[] = [];
      for (let i = 1; i < timestamps.length; i++) {
        const diffDays = Math.round((timestamps[i] - timestamps[i - 1]) / DAY_MS);
        if (diffDays >= 2) gaps.push(diffDays);
      }
      if (gaps.length > 0) {
        avgInterval = Math.max(7, Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length));
        intervalSource = 'ledger';
      }
    }

    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let daysSinceLastOrder =
      typeof c.daysSinceLastOrder === 'number' && Number.isFinite(c.daysSinceLastOrder)
        ? Math.max(0, c.daysSinceLastOrder)
        : 0;
    if (timestamps.length > 0) {
      const latestDt = new Date(timestamps[timestamps.length - 1]);
      const latestMid = new Date(latestDt.getFullYear(), latestDt.getMonth(), latestDt.getDate()).getTime();
      daysSinceLastOrder = Math.max(0, Math.round((todayMid - latestMid) / DAY_MS));
    }
    const daysPastExpected = daysSinceLastOrder - avgInterval;
    const isSilentAttrition = daysPastExpected > 0;

    // Derive Last Order Date from true latest billed order date so Expected Date strictly equals
    // (Last Order Date + Avg Interval Days) and matches the drift badge on every row.
    const lastOrderDate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - daysSinceLastOrder,
    );
    const expectedDate = new Date(
      lastOrderDate.getFullYear(),
      lastOrderDate.getMonth(),
      lastOrderDate.getDate() + avgInterval,
    );
    const expectedReorderDateIso = Number.isNaN(expectedDate.getTime())
      ? null
      : `${expectedDate.getFullYear()}-${String(expectedDate.getMonth() + 1).padStart(2, '0')}-${String(expectedDate.getDate()).padStart(2, '0')}`;

    rows.push({
      customerId: c.id,
      customerName: c.firmName || c.name,
      state: resolveMasterStateName(c.state, c.district) || 'Unassigned',
      district: normalizeTerritoryPart(c.district) || '—',
      tier: c.tier,
      avgReorderIntervalDays: avgInterval,
      intervalSource,
      daysSinceLastOrder,
      daysPastExpected,
      expectedReorderDateIso,
      isSilentAttrition,
      avgMonthlyBilling: Math.round(Number(c.avg6MoSales) || 0),
      outstandingBalance: Math.round(Number(c.outstandingBalance) || 0),
      customer: c,
    });
  }

  return rows.sort(
    (a, b) =>
      Number(b.isSilentAttrition) - Number(a.isSilentAttrition) ||
      b.daysPastExpected - a.daysPastExpected ||
      b.avgMonthlyBilling - a.avgMonthlyBilling,
  );
}

// --- PORTFOLIO & EXPIRY PUSH PULSE ---

export interface PortfolioPulseSku {
  id: string;
  brandName: string;
  composition: string;
  segment: string;
  packing: string;
  units30d: number;
  unitsPrior30d: number;
  deltaPct: number;
  revenue30d: number;
  batchHint?: string;
}

export interface PortfolioAndExpiryPulseResult {
  topGrowingBrands: PortfolioPulseSku[];
  decliningSkus: PortfolioPulseSku[];
  nearExpiryOrOverstockBatches: PortfolioPulseSku[];
}

export function computePortfolioAndExpiryPulse(params: {
  products: Product[];
  invoices: Invoice[];
  now?: Date;
}): PortfolioAndExpiryPulseResult {
  const { products, invoices, now = new Date() } = params;
  const nowMs = now.getTime();
  const d30Ms = nowMs - 30 * DAY_MS;
  const d60Ms = nowMs - 60 * DAY_MS;
  const expiryCutoffMs = nowMs + 180 * DAY_MS;

  const normalizeName = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const prodLookup = products.map((p) => ({ product: p, norm: normalizeName(p.brandName) }));
  const findProduct = (name: string): Product | undefined => {
    const n = normalizeName(name);
    if (!n) return undefined;
    return (
      prodLookup.find((x) => x.norm === n)?.product ||
      prodLookup.find((x) => x.norm && (n.includes(x.norm) || x.norm.includes(n)))?.product
    );
  };

  const stats = new Map<
    string,
    {
      product?: Product;
      brandName: string;
      units30: number;
      unitsPrior: number;
      rev30: number;
      totalUnits: number;
    }
  >();

  for (const p of products) {
    if (p.status === 'Inactive') continue;
    stats.set(p.id, {
      product: p,
      brandName: p.brandName,
      units30: 0,
      unitsPrior: 0,
      rev30: 0,
      totalUnits: 0,
    });
  }

  for (const inv of invoices) {
    if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
    const invDate = parseLocalDate(inv.date);
    const ms = invDate.getTime();
    if (Number.isNaN(ms)) continue;
    for (const item of inv.items || []) {
      const matched = findProduct(item.productName);
      const key = matched ? matched.id : `raw-${normalizeName(item.productName)}`;
      if (!stats.has(key)) {
        stats.set(key, {
          brandName: item.productName,
          units30: 0,
          unitsPrior: 0,
          rev30: 0,
          totalUnits: 0,
        });
      }
      const entry = stats.get(key)!;
      const qty = Number(item.quantity) || 0;
      const amt = Number(item.amount) || qty * (Number(item.rate) || 0);
      entry.totalUnits += qty;
      if (ms >= d30Ms && ms <= nowMs) {
        entry.units30 += qty;
        entry.rev30 += amt;
      } else if (ms >= d60Ms && ms < d30Ms) {
        entry.unitsPrior += qty;
      }
    }
  }

  const topGrowingBrands: PortfolioPulseSku[] = [];
  const decliningSkus: PortfolioPulseSku[] = [];
  const nearExpiryOrOverstockBatches: PortfolioPulseSku[] = [];

  stats.forEach((entry, key) => {
    const prod = entry.product;
    const deltaPct =
      entry.unitsPrior > 0
        ? Math.round(((entry.units30 - entry.unitsPrior) / entry.unitsPrior) * 100)
        : entry.units30 > 0
          ? 100
          : 0;

    const row: PortfolioPulseSku = {
      id: key,
      brandName: entry.brandName,
      composition: prod?.composition || 'Formulation SKU',
      segment: prod?.segment || 'General',
      packing: prod?.packing || 'Standard Pack',
      units30d: entry.units30,
      unitsPrior30d: entry.unitsPrior,
      deltaPct,
      revenue30d: Math.round(entry.rev30),
    };

    if (entry.units30 > 0 && deltaPct >= 0) {
      topGrowingBrands.push(row);
    }
    if (entry.unitsPrior > 0 && deltaPct < -20) {
      decliningSkus.push(row);
    }

    const rawExpiry =
      (prod as any)?.batchExpiry ||
      (prod as any)?.expiryDate ||
      (prod as any)?.batch_expiry ||
      null;
    if (rawExpiry) {
      const expMs = parseLocalDate(String(rawExpiry)).getTime();
      if (!Number.isNaN(expMs) && expMs <= expiryCutoffMs) {
        nearExpiryOrOverstockBatches.push({
          ...row,
          batchHint: `Exp ${String(rawExpiry).slice(0, 10)}`,
        });
        return;
      }
    }

    // Overstock / dormant catalog SKU with 0 dispatches in last 30d ready for scheme push
    if (prod && entry.units30 === 0) {
      nearExpiryOrOverstockBatches.push({
        ...row,
        batchHint: entry.totalUnits > 0 ? '0 dispatches (30d) · Slow Stock' : 'Unbilled Catalog SKU · Scheme Push',
      });
    }
  });

  return {
    topGrowingBrands: topGrowingBrands
      .sort((a, b) => b.revenue30d - a.revenue30d || b.deltaPct - a.deltaPct)
      .slice(0, 5),
    decliningSkus: decliningSkus
      .sort((a, b) => a.deltaPct - b.deltaPct || b.unitsPrior30d - a.unitsPrior30d)
      .slice(0, 5),
    nearExpiryOrOverstockBatches: nearExpiryOrOverstockBatches.slice(0, 6),
  };
}

// --- PERFORMANCE SECTION CHARTS: REVENUE VS CASH COLLECTION & DIVISION MIX ---

export interface RevenueCollectionTrajectoryPoint {
  label: string;
  billed: number;
  collected: number;
  target: number;
}

export function computeRevenueCollectionTrajectory(params: {
  allCustomers: Customer[];
  scopedCustomers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  payments: Payment[];
  userSettings: UserSettings | null;
  dateRange?: { start: string; end: string };
  mode?: 'monthly' | 'daily';
  now?: Date;
}): {
  points: RevenueCollectionTrajectoryPoint[];
  totalBilled: number;
  totalCollected: number;
  monthlyTarget: number;
} {
  const {
    allCustomers,
    scopedCustomers,
    sales,
    invoices,
    payments,
    userSettings,
    dateRange,
    mode = 'monthly',
    now = new Date(),
  } = params;

  const unified = computeUnifiedPeriodMetrics({
    allCustomers,
    scopedCustomers,
    sales,
    invoices,
    userSettings,
    dateRange,
    now,
  });

  const allowedIds = new Set(scopedCustomers.map((c) => c.id));
  const reconciledOrders = buildReconciledOrders(sales, invoices, allowedIds);

  if (mode === 'daily') {
    const year = now.getFullYear();
    const month = now.getMonth();
    const currentDay = now.getDate();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const pacing = buildQuotaPacingSummary({
      scopedCustomers,
      sales,
      invoices,
      monthlyTarget: unified.monthlyTarget,
      mtdBilledRevenue: unified.mtdBilledRevenue,
      now,
    });

    const dailyCollected = new Map<number, number>();
    for (const p of payments) {
      if (!allowedIds.has(p.customerId)) continue;
      const d = parseLocalDate(p.date);
      if (Number.isNaN(d.getTime())) continue;
      if (d.getFullYear() === year && d.getMonth() === month) {
        const dayNum = d.getDate();
        dailyCollected.set(dayNum, (dailyCollected.get(dayNum) ?? 0) + (Number(p.amount) || 0));
      }
    }

    let cumCollected = 0;
    const points: RevenueCollectionTrajectoryPoint[] = [];
    for (let d = 1; d <= currentDay; d++) {
      cumCollected += dailyCollected.get(d) ?? 0;
      const pPoint = pacing.points.find((pt) => pt.dayNum === d);
      points.push({
        label: `Day ${d}`,
        billed: pPoint?.actual ?? 0,
        collected: Math.round(cumCollected),
        target: pPoint?.target ?? Math.round(unified.monthlyTarget * getPcdBaselineCumulativeShare(d, daysInMonth)),
      });
    }

    return {
      points,
      totalBilled: unified.mtdBilledRevenue,
      totalCollected: Math.round(cumCollected),
      monthlyTarget: unified.monthlyTarget,
    };
  }

  // Monthly mode: last 6 calendar months
  const points: RevenueCollectionTrajectoryPoint[] = [];
  let totalBilled = 0;
  let totalCollected = 0;

  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const isCurrentMonth = y === now.getFullYear() && m === now.getMonth();

    let billed = reconciledOrders
      .filter((o) => o.dateObj.getFullYear() === y && o.dateObj.getMonth() === m)
      .reduce((s, o) => s + o.amount, 0);

    if (isCurrentMonth && billed === 0 && unified.mtdBilledRevenue > 0) {
      billed = unified.mtdBilledRevenue;
    }

    const collected = payments
      .filter((p) => {
        if (!allowedIds.has(p.customerId)) return false;
        const pd = parseLocalDate(p.date);
        return !Number.isNaN(pd.getTime()) && pd.getFullYear() === y && pd.getMonth() === m;
      })
      .reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);

    totalBilled += billed;
    totalCollected += collected;

    points.push({
      label: d.toLocaleString('en-US', { month: 'short' }),
      billed: Math.round(billed),
      collected: Math.round(collected),
      target: unified.monthlyTarget,
    });
  }

  return {
    points,
    totalBilled: Math.round(totalBilled),
    totalCollected: Math.round(totalCollected),
    monthlyTarget: unified.monthlyTarget,
  };
}

export interface DivisionMixDonutSlice {
  division: string;
  amount: number;
  sharePct: number;
  color: string;
}

const DIVISION_DONUT_COLORS: Record<string, string> = {
  'Cardio-Diabetic': '#2563eb',
  Antibiotics: '#10b981',
  Gastroenterology: '#f59e0b',
  'Ortho-Neuro': '#6366f1',
  Pediatrics: '#ec4899',
  Dermatology: '#06b6d4',
  'Critical Care': '#ef4444',
  Gynecology: '#8b5cf6',
  General: '#64748b',
};

export function computeTherapeuticDivisionTotals(params: {
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  products: Product[];
  monthlyTarget?: number;
}): {
  slices: DivisionMixDonutSlice[];
  totalRevenue: number;
} {
  const matrix = computeStateDivisionMatrix(params);
  const totals = new Map<string, number>();

  for (const stateRow of matrix.states) {
    for (const [div, amt] of Object.entries(stateRow.divisions)) {
      if (amt > 0) {
        totals.set(div, (totals.get(div) ?? 0) + amt);
      }
    }
  }

  const totalRevenue = matrix.totalRevenue;
  const sorted = Array.from(totals.entries()).sort((a, b) => b[1] - a[1]);

  let remPct = 1000; // tenths of percent for clean 100.0% sum
  const slices: DivisionMixDonutSlice[] = sorted.map(([division, amount], idx) => {
    const tenths =
      totalRevenue > 0
        ? idx === sorted.length - 1
          ? Math.max(0, remPct)
          : Math.round((amount / totalRevenue) * 1000)
        : 0;
    remPct -= tenths;

    return {
      division,
      amount: Math.round(amount),
      sharePct: tenths / 10,
      color: DIVISION_DONUT_COLORS[division] || '#64748b',
    };
  });

  return { slices, totalRevenue };
}
