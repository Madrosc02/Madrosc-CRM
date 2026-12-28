import { Product, Invoice, Customer } from '../types';
import { getPcdUnitEconomics, loadPcdProductOverrides, type PcdUnitEconomics } from '../lib/pcdUnitEconomics';
import { resolveMasterStateName } from '../data/indianStatesAndDistricts';

export interface BuyerInfo {
  customerId: string;
  customerName: string;
  state: string;
  district: string;
  quantity: number;
  revenue: number;
  averageMargin: number;
  lastPurchaseDate: string;
}

export interface StateDemandRow {
  state: string;
  quantity: number;
  revenue: number;
  partnerCount: number;
}

export interface ProductMetrics {
  productId: string;
  totalSoldQty: number;
  totalRevenue: number;
  totalNetProfit: number;
  averageMarginPercent: number;
  averageMonthlySale: number;
  trend: 'up' | 'down' | 'flat';
  trendPercentage: number;
  category: 'Top Selling' | 'Slow Moving' | 'Declining' | 'Stable' | 'Untapped';
  priceAnomalies: number;
  lastSoldDate: string | null;
  buyers: BuyerInfo[];
  stateBreakdown: StateDemandRow[];
  economics: PcdUnitEconomics;
}

const normalizeName = (name: string) => (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const parseLocalDate = (dateStr: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(dateStr);
};

export function calculateProductMetrics(
  products: Product[],
  invoices: Invoice[],
  customers: Customer[],
  dateRange?: { start: string; end: string },
): Map<string, ProductMetrics> {
  const metricsMap = new Map<string, ProductMetrics>();
  const overridesMap = loadPcdProductOverrides();
  const baseEconMap = new Map<string, PcdUnitEconomics>();

  products.forEach(p => {
    const econ = getPcdUnitEconomics(p, 0, overridesMap);
    baseEconMap.set(p.id, econ);
    metricsMap.set(p.id, {
      productId: p.id,
      totalSoldQty: 0,
      totalRevenue: 0,
      totalNetProfit: 0,
      averageMarginPercent: econ.netMarginPercent,
      averageMonthlySale: 0,
      trend: 'flat',
      trendPercentage: 0,
      category: 'Untapped',
      priceAnomalies: 0,
      lastSoldDate: null,
      buyers: [],
      stateBreakdown: [],
      economics: econ,
    });
  });

  const parsedEnd = dateRange?.end ? parseLocalDate(dateRange.end) : null;
  const parsedStart = dateRange?.start ? parseLocalDate(dateRange.start) : null;

  const activeInvoices = invoices.filter(
    (inv) => !inv.isSuperseded && inv.reconciliationSource !== 'SUPERSEDED_BY_MARG',
  );

  const filteredInvoices =
    dateRange &&
    parsedStart &&
    parsedEnd &&
    !Number.isNaN(parsedStart.getTime()) &&
    !Number.isNaN(parsedEnd.getTime())
      ? activeInvoices.filter(inv => {
          const d = parseLocalDate(inv.date);
          if (Number.isNaN(d.getTime())) return false;
          const start = new Date(parsedStart);
          start.setHours(0, 0, 0, 0);
          const end = new Date(parsedEnd);
          end.setHours(23, 59, 59, 999);
          return d >= start && d <= end;
        })
      : activeInvoices;

  const anchorDate =
    parsedEnd && !Number.isNaN(parsedEnd.getTime())
      ? new Date(parsedEnd.getFullYear(), parsedEnd.getMonth(), parsedEnd.getDate(), 23, 59, 59, 999)
      : new Date();
  const thirtyDaysAgo = new Date(anchorDate.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sixtyDaysAgo = new Date(anchorDate.getTime() - 60 * 24 * 60 * 60 * 1000);

  const productMargins: Record<string, number[]> = {};
  const productProfits: Record<string, number> = {};
  const recentSales: Record<string, number> = {};
  const previousSales: Record<string, number> = {};

  const buyerTracking: Record<
    string,
    Record<string, { qty: number; rev: number; margins: number[]; lastDate: string }>
  > = {};

  const productLookup = products.map(p => ({
    ...p,
    normalizedName: normalizeName(p.brandName),
  }));

  const findProduct = (invoiceItemName: string) => {
    const norm = normalizeName(invoiceItemName);
    if (!norm) return undefined;
    let match = productLookup.find(p => p.normalizedName && p.normalizedName === norm);
    if (match) return match;
    match = productLookup.find(
      p => p.normalizedName && (norm.includes(p.normalizedName) || p.normalizedName.includes(norm)),
    );
    return match;
  };

  filteredInvoices.forEach(invoice => {
    const invDate = parseLocalDate(invoice.date);
    if (Number.isNaN(invDate.getTime())) return;

    (invoice.items || []).forEach(item => {
      const product = findProduct(item.productName);
      if (!product) return;

      const pid = product.id;
      const metrics = metricsMap.get(pid)!;
      const baseEcon = baseEconMap.get(pid)!;

      const qty = Math.max(0, Number(item.quantity) || 0);
      const ptsNetRate = baseEcon.netPcdRate > 0 ? baseEcon.netPcdRate : Math.max(0, Number(item.rate) || 0);
      const amount = Math.round(qty * ptsNetRate);
      const effectiveItemRate = ptsNetRate;

      metrics.totalSoldQty += qty;
      metrics.totalRevenue += amount;

      if (!metrics.lastSoldDate || new Date(metrics.lastSoldDate) < invDate) {
        metrics.lastSoldDate = invoice.date;
      }

      // Check anomaly against Landing Cost (COGS)
      if (effectiveItemRate < baseEcon.landingCost) {
        metrics.priceAnomalies += 1;
      }

      // Net realization after trade scheme dilution vs Landing Cost (COGS)
      const realizedUnit = effectiveItemRate * (1 - baseEcon.schemeDilutionPct / 100);
      let margin = baseEcon.netMarginPercent;
      if (realizedUnit > 0 && baseEcon.landingCost > 0) {
        margin = ((realizedUnit - baseEcon.landingCost) / realizedUnit) * 100;
      }
      if (!productMargins[pid]) productMargins[pid] = [];
      productMargins[pid].push(margin);
      productProfits[pid] = (productProfits[pid] || 0) + (realizedUnit - baseEcon.landingCost) * qty;

      if (!buyerTracking[pid]) buyerTracking[pid] = {};
      if (!buyerTracking[pid][invoice.customerId]) {
        buyerTracking[pid][invoice.customerId] = {
          qty: 0,
          rev: 0,
          margins: [],
          lastDate: invoice.date,
        };
      }

      const bTracker = buyerTracking[pid][invoice.customerId];
      bTracker.qty += qty;
      bTracker.rev += amount;
      bTracker.margins.push(margin);
      if (new Date(invoice.date) > new Date(bTracker.lastDate)) {
        bTracker.lastDate = invoice.date;
      }

      if (invDate >= thirtyDaysAgo) {
        recentSales[pid] = (recentSales[pid] || 0) + qty;
      } else if (invDate >= sixtyDaysAgo && invDate < thirtyDaysAgo) {
        previousSales[pid] = (previousSales[pid] || 0) + qty;
      }
    });
  });

  const earliestDate = filteredInvoices.reduce((min, inv) => {
    const d = parseLocalDate(inv.date);
    return !Number.isNaN(d.getTime()) && d < min ? d : min;
  }, anchorDate);

  const daysActive = Math.max(1, (anchorDate.getTime() - earliestDate.getTime()) / (1000 * 60 * 60 * 24));
  const monthsActive = daysActive / 30;

  const productById = new Map(products.map(p => [p.id, p]));
  const customerById = new Map(customers.map(c => [c.id, c]));

  metricsMap.forEach((metrics, pid) => {
    const product = productById.get(pid);
    const baseEcon = baseEconMap.get(pid)!;

    const margins = productMargins[pid];
    if (margins && margins.length > 0) {
      metrics.averageMarginPercent =
        Math.round((margins.reduce((a, b) => a + b, 0) / margins.length) * 10) / 10;
    } else {
      metrics.averageMarginPercent = baseEcon.netMarginPercent;
    }

    metrics.totalNetProfit =
      metrics.totalSoldQty > 0
        ? Math.round(productProfits[pid] || 0)
        : 0;

    if (buyerTracking[pid]) {
      const pidBuyers = buyerTracking[pid];
      metrics.buyers = Object.keys(pidBuyers)
        .map(cid => {
          const b = pidBuyers[cid];
          const cust = customerById.get(cid);
          const avgMargin =
            b.margins.length > 0
              ? b.margins.reduce((x, y) => x + y, 0) / b.margins.length
              : metrics.averageMarginPercent;
          return {
            customerId: cid,
            customerName: cust ? cust.firmName : 'Unknown Partner',
            state: resolveMasterStateName(cust?.state) || cust?.state || 'Unassigned',
            district: cust?.district || '—',
            quantity: b.qty,
            revenue: b.rev,
            averageMargin: avgMargin,
            lastPurchaseDate: b.lastDate,
          };
        })
        .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity);

      const stateAgg = new Map<string, { quantity: number; revenue: number; partners: Set<string> }>();
      for (const b of metrics.buyers) {
        const entry = stateAgg.get(b.state) || { quantity: 0, revenue: 0, partners: new Set<string>() };
        entry.quantity += b.quantity;
        entry.revenue += b.revenue;
        entry.partners.add(b.customerId);
        stateAgg.set(b.state, entry);
      }
      metrics.stateBreakdown = Array.from(stateAgg.entries())
        .map(([state, v]) => ({
          state,
          quantity: v.quantity,
          revenue: Math.round(v.revenue),
          partnerCount: v.partners.size,
        }))
        .sort((a, b) => b.revenue - a.revenue);
    }

    metrics.averageMonthlySale = metrics.totalSoldQty / Math.max(1, monthsActive);

    // Recompute unit economics using actual monthly velocity for accurate Days of Cover & Reorder Point
    if (product) {
      metrics.economics = getPcdUnitEconomics(product, metrics.averageMonthlySale, overridesMap);
    }

    // Standardize SKU Revenue strictly from (Units Sold × PTS/Net Rate) across KPIs, Charts & Buyers
    const ptsNetRate = metrics.economics.netPcdRate;
    metrics.totalRevenue = Math.round(metrics.totalSoldQty * ptsNetRate);
    metrics.totalNetProfit =
      metrics.totalSoldQty > 0
        ? Math.round(
            metrics.totalSoldQty *
              (metrics.economics.effectiveNetRealization - metrics.economics.landingCost),
          )
        : 0;
    metrics.averageMarginPercent = metrics.economics.netMarginPercent;
    if (metrics.buyers.length > 0) {
      metrics.buyers = metrics.buyers
        .map(b => ({
          ...b,
          revenue: Math.round(b.quantity * ptsNetRate),
          averageMargin: metrics.economics.netMarginPercent,
        }))
        .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity);

      const stateAgg = new Map<string, { quantity: number; revenue: number; partners: Set<string> }>();
      for (const b of metrics.buyers) {
        const entry = stateAgg.get(b.state) || { quantity: 0, revenue: 0, partners: new Set<string>() };
        entry.quantity += b.quantity;
        entry.revenue += b.revenue;
        entry.partners.add(b.customerId);
        stateAgg.set(b.state, entry);
      }
      metrics.stateBreakdown = Array.from(stateAgg.entries())
        .map(([state, v]) => ({
          state,
          quantity: v.quantity,
          revenue: Math.round(v.revenue),
          partnerCount: v.partners.size,
        }))
        .sort((a, b) => b.revenue - a.revenue);
    }

    const recent = recentSales[pid] || 0;
    const previous = previousSales[pid] || 0;

    if (previous === 0 && recent > 0) {
      metrics.trend = 'up';
      metrics.trendPercentage = 100;
    } else if (previous === 0 && recent === 0) {
      metrics.trend = 'flat';
      metrics.trendPercentage = 0;
    } else {
      const diff = ((recent - previous) / previous) * 100;
      metrics.trendPercentage = diff;
      if (diff > 10) metrics.trend = 'up';
      else if (diff < -10) metrics.trend = 'down';
      else metrics.trend = 'flat';
    }

    if (metrics.totalSoldQty === 0) {
      metrics.category = 'Untapped';
    } else if (metrics.trendPercentage < -20) {
      metrics.category = 'Declining';
    } else if (metrics.averageMonthlySale > 50 && metrics.trend !== 'down') {
      metrics.category = 'Top Selling';
    } else if (metrics.trend === 'down' && metrics.totalSoldQty > 0) {
      metrics.category = 'Declining';
    } else if (metrics.averageMonthlySale > 0 && metrics.averageMonthlySale < 10) {
      metrics.category = 'Slow Moving';
    } else {
      metrics.category = 'Stable';
    }
  });

  return metricsMap;
}
