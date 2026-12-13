import React, { useMemo } from 'react';
import { Customer } from '../../types';
import { useApp } from '../../contexts/AppContext';
import { computeStateDivisionMatrix } from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';

interface TerritoryKPIRowProps {
    customers: Customer[];
}

const TerritoryKPIRow: React.FC<TerritoryKPIRowProps> = ({ customers }) => {
    const { invoices, allPayments, products, userSettings } = useApp();

    const kpis = useMemo(() => {
        const result = computeStateDivisionMatrix({
            customers,
            invoices,
            payments: allPayments,
            products,
            monthlyTarget: userSettings?.monthlyRevenueTarget,
        });

        let topRevenue = { state: '-', value: 0 };
        let topGrowth = { state: '-', value: -Infinity };
        let untapped = { state: '-', customers: 0, aov: Infinity };

        result.states.forEach((row) => {
            if (row.revenue > topRevenue.value) {
                topRevenue = { state: row.state, value: row.revenue };
            }
            if (row.growthPct > topGrowth.value) {
                topGrowth = { state: row.state, value: row.growthPct };
            }
            if (row.customersCount >= 1 && row.aov < untapped.aov) {
                untapped = { state: row.state, customers: row.customersCount, aov: row.aov };
            }
        });

        if (topGrowth.value === -Infinity) {
            topGrowth = { state: '-', value: 0 };
        }
        if (untapped.aov === Infinity) {
            untapped = { state: '-', customers: 0, aov: 0 };
        }

        return { topRevenue, topGrowth, untapped };
    }, [customers, invoices, allPayments, products, userSettings?.monthlyRevenueTarget]);

    return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="card-base p-6 bg-gradient-to-br from-indigo-500 to-indigo-700 text-white border-0 shadow-lg relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-20">
                    <i className="fas fa-crown text-6xl"></i>
                </div>
                <div className="relative z-10">
                    <p className="text-indigo-100 text-sm font-medium uppercase tracking-wider mb-2">Top Revenue Region</p>
                    <h3 className="text-2xl font-bold mb-1">{kpis.topRevenue.state}</h3>
                    <div className="text-3xl font-mono font-bold text-white">
                        {formatLakhs(kpis.topRevenue.value)}
                    </div>
                </div>
            </div>

            <div className="card-base p-6 bg-gradient-to-br from-emerald-500 to-emerald-700 text-white border-0 shadow-lg relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-20">
                    <i className="fas fa-chart-line text-6xl"></i>
                </div>
                <div className="relative z-10">
                    <p className="text-emerald-100 text-sm font-medium uppercase tracking-wider mb-2">Fastest Growing</p>
                    <h3 className="text-2xl font-bold mb-1">{kpis.topGrowth.state}</h3>
                    <div className="text-3xl font-mono font-bold text-white">
                        {kpis.topGrowth.value >= 0 ? '+' : ''}{kpis.topGrowth.value.toFixed(1)}%
                    </div>
                </div>
            </div>

            <div className="card-base p-6 bg-gradient-to-br from-amber-500 to-amber-700 text-white border-0 shadow-lg relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-20">
                    <i className="fas fa-bullseye text-6xl"></i>
                </div>
                <div className="relative z-10">
                    <p className="text-amber-100 text-sm font-medium uppercase tracking-wider mb-2">Untapped Potential</p>
                    <h3 className="text-2xl font-bold mb-1">{kpis.untapped.state === '-' ? 'N/A' : kpis.untapped.state}</h3>
                    <div className="text-sm text-amber-50">
                        {kpis.untapped.state === '-'
                            ? 'No state data available yet'
                            : `${kpis.untapped.customers} partner${kpis.untapped.customers === 1 ? '' : 's'} · Avg value ${formatINR(kpis.untapped.aov)}`}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default TerritoryKPIRow;
