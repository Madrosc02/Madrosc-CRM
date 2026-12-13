import { Customer } from '../types';
import { formatINR } from '../lib/currencyFormat';

export interface RevenueOpportunity {
    id: string;
    type: 'tier-upgrade' | 'reactivation' | 'consistency';
    title: string;
    description: string;
    potentialRevenue: number;
    difficulty: 'Low' | 'Medium' | 'High';
    action: string;
    customerName: string;
    customerId: string;
}

export function analyzeRevenueOpportunities(customers: Customer[]): RevenueOpportunity[] {
    const opportunities: RevenueOpportunity[] = [];

    customers.forEach(customer => {
        const displayName = customer.firmName || customer.name;
        const avgSales = customer.avg6MoSales || 0;
        const currentSales = customer.salesThisMonth || 0;

        // 1. Tier Upgrade Opportunities (exclude 'Dead' accounts from low-difficulty upgrades)
        if (customer.tier !== 'Platinum' && customer.tier !== 'Dead') {
            let nextTier = '';
            let threshold = 0;

            if (customer.tier === 'Bronze') {
                nextTier = 'Silver';
                threshold = 50000;
            } else if (customer.tier === 'Silver') {
                nextTier = 'Gold';
                threshold = 100000;
            } else if (customer.tier === 'Gold') {
                nextTier = 'Platinum';
                threshold = 200000;
            }

            if (threshold > 0 && avgSales < threshold && avgSales > threshold * 0.8) {
                const gap = threshold - avgSales;
                opportunities.push({
                    id: `upgrade-${customer.id}`,
                    type: 'tier-upgrade',
                    title: `Upgrade to ${nextTier}`,
                    description: `${displayName} is only ${formatINR(gap)} away from ${nextTier} tier.`,
                    potentialRevenue: gap,
                    difficulty: 'Low',
                    action: 'Pitch Volume Discount',
                    customerName: displayName,
                    customerId: customer.id
                });
            }
        }

        // 2. Reactivation (High Value Lost / Dead Customers)
        if (
            (customer.tier === 'Dead' && avgSales > 0) ||
            (avgSales > 50000 && currentSales === 0 && (customer.daysSinceLastOrder || 0) > 45 && (customer.daysSinceLastOrder || 0) < 90)
        ) {
            opportunities.push({
                id: `reactivate-${customer.id}`,
                type: 'reactivation',
                title: 'Win-Back High Value',
                description: `Reactivate ${displayName} to restore ${formatINR(avgSales)} monthly revenue.`,
                potentialRevenue: avgSales,
                difficulty: customer.tier === 'Dead' ? 'High' : 'Medium',
                action: 'Schedule Visit',
                customerName: displayName,
                customerId: customer.id
            });
        }

        // 3. Consistency (Erratic Ordering)
        if (currentSales > 0 && currentSales < avgSales * 0.5) {
            opportunities.push({
                id: `consistency-${customer.id}`,
                type: 'consistency',
                title: 'Boost Order Volume',
                description: `${displayName} is ordering 50% below their average this month.`,
                potentialRevenue: avgSales - currentSales,
                difficulty: 'Low',
                action: 'Check Stock',
                customerName: displayName,
                customerId: customer.id
            });
        }
    });

    return opportunities.sort((a, b) => b.potentialRevenue - a.potentialRevenue);
}
