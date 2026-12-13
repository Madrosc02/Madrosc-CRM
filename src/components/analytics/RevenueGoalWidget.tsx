import React, { useMemo } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { useApp } from '../../contexts/AppContext';
import { computeUnifiedPeriodMetrics } from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';

const RevenueGoalWidget: React.FC = () => {
    const { customers, sales, invoices, userSettings, analyticsFilters } = useApp();

    const { currentSales, monthlyGoal } = useMemo(() => {
        const unified = computeUnifiedPeriodMetrics({
            allCustomers: customers,
            scopedCustomers: customers,
            sales,
            invoices,
            userSettings,
            dateRange: analyticsFilters.dateRange,
        });
        return {
            currentSales: unified.mtdBilledRevenue,
            monthlyGoal: unified.monthlyTarget,
        };
    }, [customers, sales, invoices, userSettings, analyticsFilters.dateRange]);

    const MONTHLY_GOAL = monthlyGoal;

    const percentage = MONTHLY_GOAL > 0 ? Math.min(100, Math.round((currentSales / MONTHLY_GOAL) * 100)) : 0;
    const remaining = Math.max(0, MONTHLY_GOAL - currentSales);

    const data = [
        { name: 'Achieved', value: currentSales },
        { name: 'Remaining', value: remaining }
    ];

    return (
        <div className="card-base p-6 h-full flex flex-col relative">
            <div className="mb-2">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">Monthly Goal</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Target vs. billed attainment</p>
            </div>
            <div className="w-full flex-grow relative min-h-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie
                            data={data}
                            cx="50%"
                            cy="50%"
                            innerRadius={70}
                            outerRadius={90}
                            startAngle={90}
                            endAngle={-270}
                            dataKey="value"
                            stroke="none"
                        >
                            {data.map((entry, index) => (
                                <Cell
                                    key={`cell-${index}`}
                                    fill={entry.name === 'Remaining' ? 'rgba(148, 163, 184, 0.22)' : '#1d4ed8'}
                                />
                            ))}
                        </Pie>
                        <Tooltip
                            formatter={(value: any) => [formatINR(Number(value || 0)), 'Amount']}
                            contentStyle={{
                                borderRadius: '0.75rem',
                                border: '1px solid var(--border-color)',
                                boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.25)',
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                            }}
                            itemStyle={{ color: 'var(--text-primary)' }}
                        />
                    </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums">{percentage}%</span>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">Achieved</span>
                </div>
            </div>

            <div className="w-full mt-4 flex justify-between text-sm bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800/80 p-3.5 rounded-xl">
                <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-0.5">Current Sales</p>
                    <p className="font-bold text-emerald-600 dark:text-emerald-400 text-base tabular-nums">
                        {formatLakhs(currentSales)}
                    </p>
                </div>
                <div className="text-right">
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-0.5">Target</p>
                    <p className="font-bold text-slate-900 dark:text-white text-base tabular-nums">
                        {formatLakhs(MONTHLY_GOAL)}
                    </p>
                </div>
            </div>
        </div>
    );
};

export default RevenueGoalWidget;
