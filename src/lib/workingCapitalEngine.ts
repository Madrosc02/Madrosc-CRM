import { extractPartnerMeta, getSanctionedCreditLimit } from './partnerMetadata';
import type {
  Customer,
  Invoice,
  PaymentCommitment,
  Product,
  Sale,
} from '../types';

export interface SeatWarmerLeadLike {
  id: string;
  firmName: string;
  state?: string | null;
  district?: string | null;
  stage: string;
}

export interface StockRunwayProductLike {
  id: string;
  brandName: string;
  composition?: string;
  packing?: string;
  stockQty?: number | null;
  mrp?: number;
  status?: string;
  leadTimeDays?: number;
  safetyStockDays?: number;
  batchMoq?: number;
}

export type CreditLightStatus = 'green' | 'amber' | 'red';

export interface CreditGovernanceSettings {
  shadowModeEnabled: boolean;
  amberOverdueDays: number;
  redOverdueDays: number;
  amberBrokenPromises: number;
  margFreshnessHours: number;
  tier1MonthlyBenchmark: number;
  tier2MonthlyBenchmark: number;
  tier3MonthlyBenchmark: number;
}

export const DEFAULT_CREDIT_GOV_SETTINGS: CreditGovernanceSettings = {
  shadowModeEnabled: true,
  amberOverdueDays: 30,
  redOverdueDays: 60,
  amberBrokenPromises: 2,
  margFreshnessHours: 48,
  tier1MonthlyBenchmark: 125_000,
  tier2MonthlyBenchmark: 75_000,
  tier3MonthlyBenchmark: 40_000,
};

export interface ProformaCreditTrafficLight {
  rawLight: CreditLightStatus;
  effectiveLight: CreditLightStatus;
  creditScore: number;
  outstanding: number;
  sanctionedLimit: number;
  projectedExposure: number;
  maxOverdueDays: number;
  brokenPromisesCount: number;
  margStaleDowngraded: boolean;
  shadowModeActive: boolean;
  blocked: boolean;
  reasons: string[];
}

const DAY_MS = 86_400_000;

function normBrandKey(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normDistrictKey(state?: string | null, district?: string | null): string {
  return `${String(state || '').trim().toLowerCase()}::${String(district || '').trim().toLowerCase()}`;
}

export function evaluateProformaCreditTrafficLight(params: {
  customer: Customer;
  proformaGrandTotal: number;
  customerInvoices?: Invoice[];
  paymentCommitments?: PaymentCommitment[];
  margSyncHoursAgo?: number | null;
  settings?: Partial<CreditGovernanceSettings>;
  hasAdminOverride?: boolean;
  hasVerifiedPromiseDate?: boolean;
  now?: Date;
}): ProformaCreditTrafficLight {
  const {
    customer,
    proformaGrandTotal,
    customerInvoices = [],
    paymentCommitments = [],
    margSyncHoursAgo = null,
    hasAdminOverride = false,
    hasVerifiedPromiseDate = false,
    now = new Date(),
  } = params;

  const cfg: CreditGovernanceSettings = {
    ...DEFAULT_CREDIT_GOV_SETTINGS,
    ...(params.settings || {}),
  };

  const nowMs = now.getTime();
  const outstanding = Math.max(0, Number(customer.outstandingBalance) || 0);
  const sanctionedLimit = getSanctionedCreditLimit(customer);
  const projectedExposure = outstanding + Math.max(0, Number(proformaGrandTotal) || 0);

  let maxOverdueDays = Math.max(0, Number((customer as Customer & { overdueDays?: number }).overdueDays) || 0);
  if (outstanding > 0) {
    for (const inv of customerInvoices) {
      if (inv.isSuperseded) continue;
      const dueIso = inv.dueDate || inv.date;
      if (!dueIso) continue;
      const baseMs = new Date(dueIso).getTime();
      if (Number.isNaN(baseMs)) continue;
      const effectiveDueMs = inv.dueDate
        ? baseMs
        : baseMs + (Number(inv.creditDays) || 30) * DAY_MS;
      if (effectiveDueMs < nowMs) {
        const ageDays = Math.floor((nowMs - effectiveDueMs) / DAY_MS);
        if (ageDays > maxOverdueDays) maxOverdueDays = ageDays;
      }
    }
  }

  let brokenPromisesCount = 0;
  for (const pc of paymentCommitments) {
    if (pc.customerId !== customer.id) continue;
    if (pc.status === 'Missed') {
      brokenPromisesCount += 1;
      continue;
    }
    if (pc.status === 'Promised' && pc.promisedDate) {
      const pMs = new Date(pc.promisedDate).getTime();
      if (!Number.isNaN(pMs) && pMs + DAY_MS < nowMs) {
        brokenPromisesCount += 1;
      }
    }
  }

  const reasons: string[] = [];
  let rawLight: CreditLightStatus = 'green';

  if (maxOverdueDays > cfg.redOverdueDays && outstanding > 0) {
    rawLight = 'red';
    reasons.push(`Overdue ${maxOverdueDays}d exceeds ${cfg.redOverdueDays}d threshold`);
  }
  if (sanctionedLimit > 0 && projectedExposure > sanctionedLimit * 1.15) {
    rawLight = 'red';
    reasons.push(`Projected exposure exceeds 115% of limit`);
  } else if (sanctionedLimit > 0 && projectedExposure > sanctionedLimit) {
    if (rawLight === 'green') rawLight = 'amber';
    reasons.push(`Projected exposure exceeds sanctioned credit limit`);
  }
  if (maxOverdueDays > cfg.amberOverdueDays && maxOverdueDays <= cfg.redOverdueDays && outstanding > 0) {
    if (rawLight === 'green') rawLight = 'amber';
    reasons.push(`Receivable aging at ${maxOverdueDays}d (>${cfg.amberOverdueDays}d)`);
  }
  if (brokenPromisesCount >= cfg.amberBrokenPromises) {
    if (rawLight === 'green') rawLight = 'amber';
    reasons.push(`${brokenPromisesCount} broken/overdue payment promise(s)`);
  }

  // Score (0-100)
  let score = 95;
  score -= Math.min(45, Math.round(maxOverdueDays * 0.55));
  score -= Math.min(30, brokenPromisesCount * 12);
  if (sanctionedLimit > 0 && projectedExposure > sanctionedLimit) {
    score -= Math.min(20, Math.round(((projectedExposure - sanctionedLimit) / sanctionedLimit) * 35));
  }
  score = Math.max(5, Math.min(100, score));

  const margStaleDowngraded =
    rawLight === 'red' &&
    margSyncHoursAgo !== null &&
    margSyncHoursAgo > cfg.margFreshnessHours;

  let effectiveLight: CreditLightStatus = margStaleDowngraded ? 'amber' : rawLight;
  if (margStaleDowngraded) {
    reasons.push(`Marg sync is ${Math.round(margSyncHoursAgo || 0)}h old (>48h) — Red block softened to Amber`);
  }

  const blocked =
    !cfg.shadowModeEnabled &&
    !hasAdminOverride &&
    ((effectiveLight === 'red') || (effectiveLight === 'amber' && !hasVerifiedPromiseDate));

  return {
    rawLight,
    effectiveLight,
    creditScore: score,
    outstanding,
    sanctionedLimit,
    projectedExposure,
    maxOverdueDays,
    brokenPromisesCount,
    margStaleDowngraded,
    shadowModeActive: cfg.shadowModeEnabled,
    blocked,
    reasons,
  };
}

export interface PurchaseStockRunwayEntry<T extends StockRunwayProductLike = StockRunwayProductLike> {
  product: T;
  stockQty: number;
  units60d: number;
  dailyVelocity: number;
  targetRunwayDays: number;
  daysOfStock: number | null;
  recommendedReorderQty: number;
  reasonTag: string;
}

export function computePurchaseStockRunway<T extends StockRunwayProductLike>(params: {
  products: T[];
  invoices: Invoice[];
  sales?: Sale[];
  defaultThresholdDays?: number;
  now?: Date;
}): PurchaseStockRunwayEntry<T>[] {
  const { products, invoices, defaultThresholdDays = 65, now = new Date() } = params;
  const nowMs = now.getTime();
  const d60Start = nowMs - 60 * DAY_MS;

  const unitsByProductId = new Map<string, number>();
  const unitsByBrandKey = new Map<string, number>();

  for (const inv of invoices) {
    if (inv.isSuperseded) continue;
    const ms = new Date(inv.date).getTime();
    if (Number.isNaN(ms) || ms < d60Start || ms > nowMs) continue;
    if (inv.lineItems && inv.lineItems.length > 0) {
      for (const li of inv.lineItems) {
        const qty = Math.max(0, Number(li.qty) || 0) + Math.max(0, Number(li.freeQty) || 0);
        if (qty <= 0) continue;
        if (li.productId) {
          unitsByProductId.set(li.productId, (unitsByProductId.get(li.productId) || 0) + qty);
        }
        const bk = normBrandKey(li.brandName);
        if (bk) {
          unitsByBrandKey.set(bk, (unitsByBrandKey.get(bk) || 0) + qty);
        }
      }
    } else {
      for (const item of inv.items || []) {
        const qty = Math.max(0, Number(item.quantity) || 0);
        if (qty <= 0) continue;
        const bk = normBrandKey(item.productName);
        if (bk) {
          unitsByBrandKey.set(bk, (unitsByBrandKey.get(bk) || 0) + qty);
        }
      }
    }
  }

  const out: PurchaseStockRunwayEntry<T>[] = [];
  for (const p of products) {
    if (p.status === 'Inactive') continue;
    if (p.stockQty === null || p.stockQty === undefined) continue;
    const stockQty = Number(p.stockQty);
    if (!Number.isFinite(stockQty)) continue;

    const bk = normBrandKey(p.brandName);
    const units60d =
      (unitsByProductId.get(p.id) || 0) > 0
        ? unitsByProductId.get(p.id) || 0
        : bk
          ? unitsByBrandKey.get(bk) || 0
          : 0;
    const dailyVelocity = Math.round((units60d / 60) * 100) / 100;
    const targetRunwayDays = Math.max(
      defaultThresholdDays,
      (Number(p.leadTimeDays) || 45) + (Number(p.safetyStockDays) || 20),
    );
    const daysOfStock = dailyVelocity > 0 ? Math.round((stockQty / dailyVelocity) * 10) / 10 : null;
    const isLowFlat = stockQty <= 50;
    const isLowRunway = daysOfStock !== null && daysOfStock <= targetRunwayDays;
    if (!isLowFlat && !isLowRunway) continue;

    const recommendedReorderQty =
      dailyVelocity > 0
        ? Math.max(0, Math.ceil(dailyVelocity * targetRunwayDays - stockQty))
        : Math.max(0, Number(p.batchMoq) || 100);

    const reasonTag =
      stockQty <= 0
        ? 'Zero Stock Critical'
        : isLowRunway && daysOfStock !== null
          ? `${daysOfStock}d runway (≤${targetRunwayDays}d mfg cycle)`
          : 'Low Buffer (≤50 boxes)';

    out.push({
      product: p,
      stockQty,
      units60d: Math.round(units60d),
      dailyVelocity,
      targetRunwayDays,
      daysOfStock,
      recommendedReorderQty,
      reasonTag,
    });
  }

  return out.sort((a, b) => {
    if (a.stockQty <= 0 && b.stockQty > 0) return -1;
    if (b.stockQty <= 0 && a.stockQty > 0) return 1;
    if (a.daysOfStock !== null && b.daysOfStock !== null) return a.daysOfStock - b.daysOfStock;
    if (a.daysOfStock !== null) return -1;
    if (b.daysOfStock !== null) return 1;
    return a.stockQty - b.stockQty;
  });
}

export interface NearExpiryBatchBuyerMatch {
  batchId?: string;
  productId: string;
  brandName: string;
  composition: string;
  packing: string;
  batchNo: string;
  expiryDate: string;
  daysToExpiry: number;
  qtyAvailable: number;
  mrp: number;
  rate: number;
  suggestedScheme: string;
  matchedBuyers: Array<{
    customerId: string;
    firmName: string;
    district: string;
    state: string;
    assignedExecutive: string;
    units180d: number;
    lastBoughtDate: string | null;
  }>;
}

export interface TwinPartnerMissingSku {
  product: Product;
  peerCount: number;
  peerBuyersTotal: number;
  mrp: number;
  rate: number;
  pitchLine: string;
}

export function computeTwinPartnerMissingSkus(params: {
  targetCustomer: Customer;
  allCustomers: Customer[];
  allInvoices: Invoice[];
  products: Product[];
  limit?: number;
}): TwinPartnerMissingSku[] {
  const { targetCustomer, allCustomers, allInvoices, products, limit = 4 } = params;
  const targetRev = Number(targetCustomer.avg6MoSales) || Number(targetCustomer.salesThisMonth) || 50_000;

  // Identify up to 15 Twin Partners (same state preferred, similar monthly scale 0.4x-2.2x)
  const twins = allCustomers
    .filter(
      (c) =>
        c.id !== targetCustomer.id &&
        c.tier !== 'Dead' &&
        (c.avg6MoSales || 0) >= targetRev * 0.4 &&
        (c.avg6MoSales || 0) <= targetRev * 2.2,
    )
    .sort((a, b) => {
      const aSameState = (a.state || '').toLowerCase() === (targetCustomer.state || '').toLowerCase() ? 1 : 0;
      const bSameState = (b.state || '').toLowerCase() === (targetCustomer.state || '').toLowerCase() ? 1 : 0;
      if (aSameState !== bSameState) return bSameState - aSameState;
      return Math.abs((a.avg6MoSales || 0) - targetRev) - Math.abs((b.avg6MoSales || 0) - targetRev);
    })
    .slice(0, 15);

  if (twins.length === 0) return [];
  const twinIds = new Set(twins.map((t) => t.id));

  const targetBought = new Set<string>();
  const twinSkuBuyers = new Map<string, Set<string>>();

  const matchProduct = (name?: string | null, pid?: string | null): Product | undefined => {
    if (pid) {
      const byId = products.find((p) => p.id === pid);
      if (byId) return byId;
    }
    const bk = normBrandKey(name);
    if (!bk) return undefined;
    return products.find(
      (p) => normBrandKey(p.brandName) === bk || (normBrandKey(p.brandName) && bk.includes(normBrandKey(p.brandName))),
    );
  };

  for (const inv of allInvoices) {
    if (inv.isSuperseded) continue;
    if (inv.lineItems && inv.lineItems.length > 0) {
      for (const li of inv.lineItems) {
        const prod = matchProduct(li.brandName, li.productId);
        if (!prod || prod.status === 'Inactive') continue;
        if (inv.customerId === targetCustomer.id) {
          targetBought.add(prod.id);
        } else if (twinIds.has(inv.customerId)) {
          const set = twinSkuBuyers.get(prod.id) || new Set<string>();
          set.add(inv.customerId);
          twinSkuBuyers.set(prod.id, set);
        }
      }
    } else {
      for (const item of inv.items || []) {
        const prod = matchProduct(item.productName, null);
        if (!prod || prod.status === 'Inactive') continue;
        if (inv.customerId === targetCustomer.id) {
          targetBought.add(prod.id);
        } else if (twinIds.has(inv.customerId)) {
          const set = twinSkuBuyers.get(prod.id) || new Set<string>();
          set.add(inv.customerId);
          twinSkuBuyers.set(prod.id, set);
        }
      }
    }
  }

  const results: TwinPartnerMissingSku[] = [];
  for (const [productId, buyerSet] of twinSkuBuyers.entries()) {
    if (targetBought.has(productId)) continue;
    const prod = products.find((p) => p.id === productId);
    if (!prod) continue;
    const peerCount = buyerSet.size;
    if (peerCount < 2 && twins.length >= 4) continue;
    const rate = Number(prod.sellingRate) || Number(prod.purchaseRate) || 0;
    const mrp = Number(prod.mrp) || 0;
    results.push({
      product: prod,
      peerCount,
      peerBuyersTotal: twins.length,
      mrp,
      rate,
      pitchLine: `${peerCount} of ${twins.length} twin partners move ${prod.brandName} regularly (0 billed by party).`,
    });
  }

  return results.sort((a, b) => b.peerCount - a.peerCount).slice(0, limit);
}

export interface MonopolySeatWarmerRow {
  customerId: string;
  firmName: string;
  state: string;
  district: string;
  assignedExecutive: string;
  avg3mBilling: number;
  districtBenchmark: number;
  yieldPct: number;
  waitingLeadsCount: number;
  topWaitingLeadNames: string[];
  severity: 'Critical' | 'Watch' | 'Healthy';
}

export function inferDistrictMonthlyBenchmark(
  state: string,
  district: string,
  cfg: Partial<CreditGovernanceSettings> = {},
): number {
  const settings = { ...DEFAULT_CREDIT_GOV_SETTINGS, ...cfg };
  const d = `${state} ${district}`.toLowerCase();
  const tier1Keywords = [
    'mumbai', 'delhi', 'bengaluru', 'bangalore', 'hyderabad', 'chennai', 'kolkata',
    'pune', 'ahmedabad', 'jaipur', 'lucknow', 'chandigarh', 'ludhiana', 'indore',
    'nagpur', 'surat', 'patna', 'bhopal', 'kanpur', 'vadodara', 'coimbatore',
    'kochi', 'ernakulam', 'guwahati', 'dehradun', 'raipur', 'ranchi',
  ];
  if (tier1Keywords.some((k) => d.includes(k))) return settings.tier1MonthlyBenchmark;
  const tier3Keywords = ['leh', 'kargil', 'kinnaur', 'lahaul', 'spiti', 'tawang', 'nicobar', 'kutch'];
  if (tier3Keywords.some((k) => d.includes(k))) return settings.tier3MonthlyBenchmark;
  return settings.tier2MonthlyBenchmark;
}

export function computeMonopolySeatWarmers(params: {
  customers: Customer[];
  leads: SeatWarmerLeadLike[];
  settings?: Partial<CreditGovernanceSettings>;
}): MonopolySeatWarmerRow[] {
  const { customers, leads, settings } = params;
  const waitingByDistrict = new Map<string, SeatWarmerLeadLike[]>();

  for (const lead of leads) {
    if (lead.stage === 'Converted' || lead.stage === 'Lost') continue;
    if (!lead.state || !lead.district) continue;
    const key = normDistrictKey(lead.state, lead.district);
    const list = waitingByDistrict.get(key) || [];
    list.push(lead);
    waitingByDistrict.set(key, list);
  }

  const rows: MonopolySeatWarmerRow[] = [];
  for (const c of customers) {
    if (c.tier === 'Dead' || c.monopolyStatus !== 'Monopoly') continue;
    if (!c.state || !c.district) continue;
    const avg3m = Math.max(0, Number(c.avg6MoSales) || Number(c.salesThisMonth) || 0);
    const bench = Math.max(
      1,
      Number(c.monthlyPotential) || inferDistrictMonthlyBenchmark(c.state, c.district, settings),
    );
    const yieldPct = Math.round((avg3m / bench) * 100);
    const waiting = waitingByDistrict.get(normDistrictKey(c.state, c.district)) || [];
    const severity: MonopolySeatWarmerRow['severity'] =
      yieldPct < 25 ? 'Critical' : yieldPct < 55 ? 'Watch' : 'Healthy';
    if (severity === 'Healthy' && waiting.length === 0) continue;

    rows.push({
      customerId: c.id,
      firmName: c.firmName || c.name,
      state: c.state,
      district: c.district,
      assignedExecutive: extractPartnerMeta(c).owner || 'Unassigned',
      avg3mBilling: Math.round(avg3m),
      districtBenchmark: Math.round(bench),
      yieldPct,
      waitingLeadsCount: waiting.length,
      topWaitingLeadNames: waiting.slice(0, 3).map((l) => l.firmName),
      severity,
    });
  }

  return rows.sort((a, b) => {
    if (b.waitingLeadsCount !== a.waitingLeadsCount) return b.waitingLeadsCount - a.waitingLeadsCount;
    return a.yieldPct - b.yieldPct;
  });
}

export function buildLocalOwnerExceptionDigest(params: {
  customers: Customer[];
  invoices: Invoice[];
  products: Product[];
  leads: SeatWarmerLeadLike[];
  paymentCommitments: PaymentCommitment[];
  nearExpiryMatches: NearExpiryBatchBuyerMatch[];
  now?: Date;
}): {
  brokenPromisesCount: number;
  brokenPromisesValue: number;
  lowRunwaySkusCount: number;
  nearExpiryBatchesCount: number;
  nearExpiryQty: number;
  seatWarmerWithLeadsCount: number;
  seatWarmersTotalCount: number;
  overdueRedCount: number;
  overdueRedValue: number;
} {
  const {
    customers,
    invoices,
    products,
    leads,
    paymentCommitments,
    nearExpiryMatches,
    now = new Date(),
  } = params;
  const nowMs = now.getTime();

  let brokenPromisesCount = 0;
  let brokenPromisesValue = 0;
  for (const pc of paymentCommitments) {
    const overdue =
      pc.status === 'Missed' ||
      (pc.status === 'Promised' && pc.promisedDate && new Date(pc.promisedDate).getTime() + DAY_MS < nowMs);
    if (overdue) {
      brokenPromisesCount += 1;
      brokenPromisesValue += Math.max(0, Number(pc.promisedAmount) || 0);
    }
  }

  const runwayList = computePurchaseStockRunway({ products, invoices, now });
  const warmers = computeMonopolySeatWarmers({ customers, leads });

  const invoicesByCust = new Map<string, Invoice[]>();
  for (const inv of invoices) {
    if (inv.isSuperseded) continue;
    const arr = invoicesByCust.get(inv.customerId) || [];
    arr.push(inv);
    invoicesByCust.set(inv.customerId, arr);
  }

  let overdueRedCount = 0;
  let overdueRedValue = 0;
  for (const c of customers) {
    const bal = Math.max(0, Number(c.outstandingBalance) || 0);
    if (c.tier === 'Dead' || bal <= 0) continue;
    let maxOverdue = Math.max(0, Number((c as Customer & { overdueDays?: number }).overdueDays) || 0);
    for (const inv of invoicesByCust.get(c.id) || []) {
      const dueIso = inv.dueDate || inv.date;
      if (!dueIso) continue;
      const baseMs = new Date(dueIso).getTime();
      if (Number.isNaN(baseMs)) continue;
      const effectiveDueMs = inv.dueDate ? baseMs : baseMs + (Number(inv.creditDays) || 30) * DAY_MS;
      if (effectiveDueMs < nowMs) {
        const age = Math.floor((nowMs - effectiveDueMs) / DAY_MS);
        if (age > maxOverdue) maxOverdue = age;
      }
    }
    if (maxOverdue > 60) {
      overdueRedCount += 1;
      overdueRedValue += bal;
    }
  }

  const under9m = nearExpiryMatches.filter((m) => m.daysToExpiry <= 275);
  return {
    brokenPromisesCount,
    brokenPromisesValue: Math.round(brokenPromisesValue),
    lowRunwaySkusCount: runwayList.length,
    nearExpiryBatchesCount: under9m.length,
    nearExpiryQty: Math.round(under9m.reduce((s, m) => s + (Number(m.qtyAvailable) || 0), 0)),
    seatWarmerWithLeadsCount: warmers.filter((w) => w.severity !== 'Healthy' && w.waitingLeadsCount > 0).length,
    seatWarmersTotalCount: warmers.filter((w) => w.severity !== 'Healthy').length,
    overdueRedCount,
    overdueRedValue: Math.round(overdueRedValue),
  };
}
