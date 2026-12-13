import React, { useMemo } from 'react';
import { useApp } from '../../contexts/AppContext';
import { formatLakhs } from '../../lib/currencyFormat';

const ActivityFeed: React.FC = () => {
    const { customers } = useApp();

    const activities = useMemo(() => {
        const feed: Array<{
            id: number;
            tag: string;
            text: string;
            icon: string;
            color: string;
            bg: string;
        }> = [];

        const pending = customers.filter(c => c.salesThisMonth === 0);
        if (pending.length > 0) {
            feed.push({
                id: 1,
                tag: 'Follow-Up Required',
                text: `${pending.length} accounts have no recorded orders this month.`,
                icon: 'fa-exclamation-triangle',
                color: 'text-amber-600 dark:text-amber-400',
                bg: 'bg-amber-50/70 dark:bg-amber-950/35 border-amber-200/60 dark:border-amber-800/40',
            });
        }

        const highValue = customers.filter(c => c.salesThisMonth > 500000);
        highValue.slice(0, 3).forEach((c, idx) => {
            feed.push({
                id: 2 + idx,
                tag: 'High-Value Order',
                text: `${c.firmName} recorded ${formatLakhs(c.salesThisMonth)} in monthly volume.`,
                icon: 'fa-check-circle',
                color: 'text-emerald-600 dark:text-emerald-400',
                bg: 'bg-emerald-50/70 dark:bg-emerald-950/35 border-emerald-200/60 dark:border-emerald-800/40',
            });
        });

        const outstanding = customers
            .filter(c => c.outstandingBalance > 100000)
            .sort((a, b) => b.outstandingBalance - a.outstandingBalance);
        if (outstanding.length > 0) {
            feed.push({
                id: 10,
                tag: 'Receivable Alert',
                text: `${outstanding[0].firmName} has ${formatLakhs(outstanding[0].outstandingBalance)} outstanding balance.`,
                icon: 'fa-file-invoice-dollar',
                color: 'text-red-600 dark:text-red-400',
                bg: 'bg-red-50/70 dark:bg-red-950/35 border-red-200/60 dark:border-red-800/40',
            });
        }

        feed.push({
            id: 99,
            tag: 'Portfolio Status',
            text: `${customers.length} total accounts synchronized cleanly.`,
            icon: 'fa-shield-alt',
            color: 'text-sky-600 dark:text-sky-400',
            bg: 'bg-sky-50/70 dark:bg-sky-950/35 border-sky-200/60 dark:border-sky-800/40',
        });

        return feed;
    }, [customers]);

    return (
        <div className="card-base p-6 h-full flex flex-col overflow-hidden">
            <div className="flex justify-between items-center mb-4">
                <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                        Executive Signals
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Live account &amp; risk priorities</p>
                </div>
            </div>

            <div className="flex-grow overflow-y-auto pr-1 custom-scrollbar">
                <div className="space-y-3">
                    {activities.map((activity) => (
                        <div
                            key={activity.id}
                            className={`flex items-start gap-3 p-3.5 rounded-xl border transition-all duration-150 ${activity.bg}`}
                        >
                            <div className={`mt-0.5 text-sm ${activity.color}`}>
                                <i className={`fas ${activity.icon}`}></i>
                            </div>
                            <div className="min-w-0">
                                <span className={`text-[10px] font-bold uppercase tracking-wider ${activity.color}`}>
                                    {activity.tag}
                                </span>
                                <p className="text-xs font-medium text-slate-700 dark:text-slate-200 mt-0.5 leading-relaxed">
                                    {activity.text}
                                </p>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default ActivityFeed;
