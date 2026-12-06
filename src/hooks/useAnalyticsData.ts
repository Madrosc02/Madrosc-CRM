import { useState, useEffect, useMemo } from 'react';
import { Customer, Sale } from '../types';
import { useApp } from '../contexts/AppContext';

export interface RevenueData {
  month: string;
  actual: number;
  target: number;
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

const parseLocalDate = (dateStr: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(dateStr);
};

export const useAnalyticsData = () => {
  const { customers, sales: allSales, isAnalyticsLoading: loading, analyticsFilters, userSettings } = useApp();

  // Apply Analytics Date Range Filter
  const filteredSales = useMemo(() => {
    const { start, end } = analyticsFilters.dateRange;
    if (!start || !end) return allSales;

    const startDate = parseLocalDate(start);
    startDate.setHours(0, 0, 0, 0);
    const endDate = parseLocalDate(end);
    endDate.setHours(23, 59, 59, 999);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return allSales;

    return allSales.filter(sale => {
      const saleDate = parseLocalDate(sale.date);
      return !Number.isNaN(saleDate.getTime()) && saleDate >= startDate && saleDate <= endDate;
    });
  }, [allSales, analyticsFilters.dateRange]);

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

    // Group sales by month-year
    const monthlySales: Record<string, number> = {};
    allSales.forEach(sale => {
      const d = parseLocalDate(sale.date);
      if (Number.isNaN(d.getTime())) return;
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      monthlySales[key] = (monthlySales[key] || 0) + (Number(sale.amount) || 0);
    });

    const baseTarget = userSettings ? userSettings.monthlyRevenueTarget : 2000;

    // Generate month objects between startD and endD
    let currentD = new Date(startD);
    while (currentD <= endD) {
      const key = `${currentD.getFullYear()}-${currentD.getMonth()}`;
      const actual = monthlySales[key] || 0;

      // Target Logic: 10% more than previous month, or base target if no history
      const prev = new Date(currentD.getFullYear(), currentD.getMonth() - 1, 1);
      const prevMonthActual = monthlySales[`${prev.getFullYear()}-${prev.getMonth()}`] || 0;

      const target = prevMonthActual > 0 ? Math.round(prevMonthActual * 1.1) : baseTarget;

      data.push({
        month: currentD.toLocaleString('default', { month: 'short' }) + (startD.getFullYear() !== endD.getFullYear() ? ` '${currentD.getFullYear().toString().slice(2)}` : ''),
        actual,
        target: Math.max(target, baseTarget)
      });

      currentD = new Date(currentD.getFullYear(), currentD.getMonth() + 1, 1);
    }

    return data;
  }, [allSales, analyticsFilters.dateRange, userSettings]);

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
      concerns.push(`Low active customers ratio (${Math.round(activeRatio * 100)}%)`);
      actions.push({ label: "Launch reactivation campaign", type: "campaign" });
    } else if (activeRatio < 0.6) {
      score -= 15;
      concerns.push("Moderate active customer engagement");
    } else {
      wins.push(`Strong active customer base (${Math.round(activeRatio * 100)}%)`);
    }

    // Check outstanding balances (deduct up to 30 points)
    const highOutstanding = customers.filter(c => c.outstandingBalance > 5000);
    if (highOutstanding.length > customers.length * 0.2) {
      score -= 30;
      concerns.push("High number of clients with large outstanding balances");
      actions.push({ label: "Focus on outstanding payments collection", type: "collection" });
    } else if (highOutstanding.length > 0) {
      score -= 10;
      actions.push({ label: `Collect payments from ${highOutstanding.length} high-balance clients`, type: "collection" });
    } else {
      wins.push("Healthy outstanding balance levels");
    }

    // Check sales growth (deduct up to 40 points) comparing current calendar month vs previous month
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const prevDate = new Date(curYear, curMonth - 1, 1);
    let thisMonthActual = 0;
    let lastMonthActual = 0;

    allSales.forEach(s => {
      const d = parseLocalDate(s.date);
      if (Number.isNaN(d.getTime())) return;
      if (d.getFullYear() === curYear && d.getMonth() === curMonth) {
        thisMonthActual += Number(s.amount) || 0;
      } else if (d.getFullYear() === prevDate.getFullYear() && d.getMonth() === prevDate.getMonth()) {
        lastMonthActual += Number(s.amount) || 0;
      }
    });

    if (lastMonthActual > 0 || thisMonthActual > 0) {
      if (thisMonthActual < lastMonthActual) {
        score -= 40;
        concerns.push("Sales are down compared to last month");
        actions.push({ label: "Identify dropping accounts", type: "churn" });
      } else if (thisMonthActual > lastMonthActual) {
        const percentageStr = lastMonthActual > 0
          ? `+${Math.round(((thisMonthActual - lastMonthActual) / lastMonthActual) * 100)}%`
          : "+100%";
        wins.push(`Sales growth maintained (${percentageStr})`);
      }
    }

    // Ensure score stays within 0-100
    score = Math.max(0, Math.min(100, score));

    return { score, wins, concerns, actions };
  }, [customers, allSales]);

  // --- ACTIONABLE INSIGHTS ---
  const actionableInsights = useMemo<InsightCategoryData[]>(() => {
    // 1. Engagement Opportunities (High avg sales, no sales this month)
    const engagementOpps = customers.filter(c => c.avg6MoSales > 1000 && c.salesThisMonth === 0);
    
    // 2. No Sales This Month
    const noSales = customers.filter(c => c.salesThisMonth === 0);
    
    // 3. Potential Churn Risk (>60 days since last order)
    const churnRisk = customers.filter(c => c.daysSinceLastOrder > 60);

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
          metric: `Avg. ₹${c.avg6MoSales.toFixed(0)}`,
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
            metric: `Last Order: ${c.daysSinceLastOrder} days ago`,
            customer: c
        }))
      },
      {
        category: 'Potential Churn Risk',
        iconType: 'AlertCircle',
        count: churnRisk.length,
        badgeColor: 'bg-purple-100 text-purple-700',
        items: churnRisk.map(c => ({
            id: c.id,
            name: c.firmName,
            location: `${c.district}, ${c.state}`,
            metric: `Inactive: ${c.daysSinceLastOrder} days`,
            customer: c
        }))
      }
    ];
  }, [customers]);

  return {
    loading,
    allSales,
    filteredSales,
    revenueOverview,
    healthScore,
    actionableInsights
  };
};
