import { formatOrderRecency } from '../lib/orderRecency';
import { useMemo } from 'react';
import { Customer } from '../types';
import { useApp } from '../contexts/AppContext';
import {
  analyzeUnifiedClientRisks,
  buildReconciledOrders,
  computeUnifiedPeriodMetrics,
  parseLocalDate,
} from '../lib/analyticsHubEngine';
import { formatINR } from '../lib/currencyFormat';

export interface RevenueData {
  month: string;
  actual: number;
  target: number | null;
  priorActual: number | null;
}

export interface InsightItem {
  id: string;
  name: string;
  location: string;
  metric: string;
  customer?: Customer;
}

export interface InsightCategoryData {
  category: string;
  iconType: 'TrendingUp' | 'AlertTriangle' | 'Clock' | 'AlertCircle';
  count: number;
  badgeColor?: string;
  items?: InsightItem[];
}

export interface HealthAction {
  label: string;
  type: string;
}

export interface HealthScoreData {
  score: number;
  wins: string[];
  concerns: string[];
  actions: HealthAction[];
}

export const useAnalyticsData = (filteredCustomers?: Customer[]) => {
  const {
    customers: allCustomers,
    sales: allSales,
    invoices,
    allPayments,
    isAnalyticsLoading: loading,
    analyticsFilters,
    userSettings,
  } = useApp();

  const customers = filteredCustomers ?? allCustomers;
  const allowedCustomerIds = useMemo(
    () => new Set(customers.map((c) => c.id)),
    [customers],
  );

  // Apply Analytics Date Range & Customer Scope Filter
  const filteredSales = useMemo(() => {
    const scoped = filteredCustomers
      ? allSales.filter((sale) => allowedCustomerIds.has(sale.customerId))
      : allSales;

    const { start, end } = analyticsFilters.dateRange;
    if (!start || !end) return scoped;

    const startDate = parseLocalDate(start);
    startDate.setHours(0, 0, 0, 0);
    const endDate = parseLocalDate(end);
    endDate.setHours(23, 59, 59, 999);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return scoped;

    return scoped.filter(sale => {
      const saleDate = parseLocalDate(sale.date);
      return !Number.isNaN(saleDate.getTime()) && saleDate >= startDate && saleDate <= endDate;
    });
  }, [allSales, filteredCustomers, allowedCustomerIds, analyticsFilters.dateRange]);

  const unifiedMetrics = useMemo(
    () =>
      computeUnifiedPeriodMetrics({
        allCustomers,
        scopedCustomers: customers,
        sales: allSales,
        invoices,
        userSettings,
        dateRange: analyticsFilters.dateRange,
      }),
    [allCustomers, customers, allSales, invoices, userSettings, analyticsFilters.dateRange],
  );

  // --- REVENUE OVERVIEW (Actual vs Target) ---
  const revenueOverview = useMemo<RevenueData[]>(() => {
    const data: RevenueData[] = [];
    const now = new Date();

    let startD = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    let endD = new Date(now.getFullYear(), now.getMonth(), 1);

    if (analyticsFilters.dateRange.start && analyticsFilters.dateRange.end) {
      const parsedStart = parseLocalDate(analyticsFilters.dateRange.start);
      const parsedEnd = parseLocalDate(analyticsFilters.dateRange.end);
      if (!Number.isNaN(parsedStart.getTime()) && !Number.isNaN(parsedEnd.getTime())) {
        startD = new Date(parsedStart.getFullYear(), parsedStart.getMonth(), 1);
        endD = new Date(parsedEnd.getFullYear(), parsedEnd.getMonth(), 1);
      }
    }

    // Group reconciled orders by month-year for the scoped customers
    const monthlySales: Record<string, number> = {};
    const reconciled = buildReconciledOrders(
      allSales,
      invoices,
      filteredCustomers ? allowedCustomerIds : undefined,
    );
    reconciled.forEach(order => {
      const d = order.dateObj;
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      monthlySales[key] = (monthlySales[key] || 0) + order.amount;
    });

    const curKey = `${now.getFullYear()}-${now.getMonth()}`;
    const customerMtdSum = customers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0);
    if ((monthlySales[curKey] || 0) === 0 && customerMtdSum > 0) {
      monthlySales[curKey] = customerMtdSum;
    }

    const baseTarget = unifiedMetrics.monthlyTarget;
    const fyQuotas = userSettings?.enterpriseSettings?.targets?.fyQuotas;
    const monthKeys = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

    // Generate month objects between startD and endD
    let currentD = new Date(startD);
    while (currentD <= endD) {
      const key = `${currentD.getFullYear()}-${currentD.getMonth()}`;
      const actual = monthlySales[key] || 0;

      const isCurrentMonth =
        currentD.getFullYear() === now.getFullYear() && currentD.getMonth() === now.getMonth();
      const prev = new Date(currentD.getFullYear(), currentD.getMonth() - 1, 1);
      const prevKey = `${prev.getFullYear()}-${prev.getMonth()}`;
      const prevActual = Object.prototype.hasOwnProperty.call(monthlySales, prevKey)
        ? monthlySales[prevKey]
        : null;

      // Never synthesize fake prior-month targets (no prevMonthActual * 1.1 fabrication):
      // Current month uses authoritative monthly target; prior months use stored FY quota only if configured (>0), else null.
      let target: number | null = null;
      if (isCurrentMonth) {
        target = baseTarget > 0 ? baseTarget : null;
      } else if (fyQuotas) {
        const stored = Number(fyQuotas[monthKeys[currentD.getMonth()]]);
        if (Number.isFinite(stored) && stored > 0) {
          target = stored;
        }
      }

      data.push({
        month: currentD.toLocaleString('default', { month: 'short' }) + (startD.getFullYear() !== endD.getFullYear() ? ` '${currentD.getFullYear().toString().slice(2)}` : ''),
        actual,
        target,
        priorActual: prevActual,
      });

      currentD = new Date(currentD.getFullYear(), currentD.getMonth() + 1, 1);
    }

    return data;
  }, [allSales, invoices, customers, filteredCustomers, allowedCustomerIds, analyticsFilters.dateRange, unifiedMetrics.monthlyTarget, userSettings?.enterpriseSettings?.targets?.fyQuotas]);

  const unifiedRisks = useMemo(
    () => analyzeUnifiedClientRisks({ customers, invoices, payments: allPayments }),
    [customers, invoices, allPayments],
  );

  // --- HEALTH SCORE & EXECUTIVE SUMMARY ---
  const healthScore = useMemo<HealthScoreData>(() => {
    let score = 100;
    const wins: string[] = [];
    const concerns: string[] = [];
    const actions: HealthAction[] = [];

    const activeCustomers = customers.filter(c => c.salesThisMonth > 0);
    const activeRatio = customers.length > 0 ? activeCustomers.length / customers.length : 0;

    // Check active ratio (deduct up to 30 points)
    if (activeRatio < 0.3) {
      score -= 30;
      concerns.push(`Low active partners ratio (${Math.round(activeRatio * 100)}%)`);
      actions.push({ label: 'Launch reactivation campaign', type: 'campaign' });
    } else if (activeRatio < 0.6) {
      score -= 15;
      concerns.push(`Moderate partner activation (${Math.round(activeRatio * 100)}%)`);
    } else {
      wins.push(`Strong active partner base (${Math.round(activeRatio * 100)}%)`);
    }

    // Check high-risk credit & churn exposure using unified risk rule (matches CreditRiskExposure & ChurnRiskDashboard)
    const highRiskClients = unifiedRisks.filter(r => r.riskLevel === 'High');
    if (highRiskClients.length > customers.length * 0.25) {
      score -= 30;
      concerns.push(`${highRiskClients.length} high-risk partners (order gap / 31d+ overdue)`);
      actions.push({ label: 'Prioritize overdue collections in Call Mode', type: 'collection' });
    } else if (highRiskClients.length > 0) {
      score -= 15;
      concerns.push(`${highRiskClients.length} high-risk partner account${highRiskClients.length === 1 ? '' : 's'}`);
      actions.push({ label: `Follow up with ${highRiskClients.length} high-risk partner${highRiskClients.length === 1 ? '' : 's'}`, type: 'collection' });
    } else {
      wins.push('Zero high-risk churn or 31d+ overdue blockers');
    }

    // Check sales growth (deduct up to 40 points) using unified MTD vs prior month billing
    const thisMonthActual = unifiedMetrics.mtdBilledRevenue;
    const lastMonthActual = unifiedMetrics.prevMonthRevenue;

    if (lastMonthActual > 0 || thisMonthActual > 0) {
      if (thisMonthActual < lastMonthActual) {
        score -= 30;
        concerns.push('MTD billing trails prior full-month total');
        actions.push({ label: 'Identify slipping stockist accounts', type: 'churn' });
      } else if (thisMonthActual > lastMonthActual) {
        const percentageStr = lastMonthActual > 0
          ? `+${Math.round(((thisMonthActual - lastMonthActual) / lastMonthActual) * 100)}%`
          : '+100%';
        wins.push(`Sales growth maintained (${percentageStr})`);
      }
    }

    score = Math.max(0, Math.min(100, score));

    return { score, wins, concerns, actions };
  }, [customers, unifiedRisks, unifiedMetrics.mtdBilledRevenue, unifiedMetrics.prevMonthRevenue]);

  // --- ACTIONABLE INSIGHTS ---
  const actionableInsights = useMemo<InsightCategoryData[]>(() => {
    const engagementOpps = customers.filter(c => c.avg6MoSales > 1000 && c.salesThisMonth === 0);
    const noSales = customers.filter(c => c.salesThisMonth === 0);
    const highRiskIds = new Set(unifiedRisks.filter(r => r.riskLevel === 'High').map(r => r.customerId));
    const churnRisk = customers.filter(c => highRiskIds.has(c.id));

    return [
      {
        category: 'Engagement Opportunities',
        iconType: 'TrendingUp',
        count: engagementOpps.length,
        badgeColor: 'bg-blue-100 text-blue-700',
        items: engagementOpps.map(c => ({
          id: c.id,
          name: c.firmName,
          location: `${c.district}, ${c.state}`,
          metric: `Avg. ${formatINR(c.avg6MoSales)}/mo`,
          customer: c
        }))
      },
      {
        category: 'No Sales This Month',
        iconType: 'AlertTriangle',
        count: noSales.length,
        badgeColor: 'bg-orange-100 text-orange-700',
        items: noSales.map(c => ({
            id: c.id,
            name: c.firmName,
            location: `${c.district}, ${c.state}`,
            metric: `Last Order: ${formatOrderRecency(c.daysSinceLastOrder)}`,
            customer: c
        }))
      },
      {
        category: 'Potential Churn Risk',
        iconType: 'AlertCircle',
        count: churnRisk.length,
        badgeColor: 'bg-rose-100 text-rose-700',
        items: churnRisk.map(c => ({
            id: c.id,
            name: c.firmName,
            location: `${c.district}, ${c.state}`,
            metric: `${c.daysSinceLastOrder === null ? 'Never ordered' : `Inactive ${c.daysSinceLastOrder}d`} · Bal ${formatINR(c.outstandingBalance || 0)}`,
            customer: c
        }))
      }
    ];
  }, [customers, unifiedRisks]);

  return {
    loading,
    allSales,
    filteredSales,
    revenueOverview,
    healthScore,
    actionableInsights
  };
};
