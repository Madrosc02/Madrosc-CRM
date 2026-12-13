
import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { useApp } from '../../contexts/AppContext';
import { formatINR, formatLakhsAxis } from '../../lib/currencyFormat';

type DatePreset = '7d' | '1m' | '3m' | '6m' | '1y' | 'custom';

const parseLocalDate = (dateStr: string): Date => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
    if (match) {
        return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
    return new Date(dateStr);
};

const SalesTrendChart: React.FC = () => {
    const { sales, isAnalyticsLoading } = useApp();
    const [selectedPreset, setSelectedPreset] = useState<DatePreset>('6m');
    const [customStartDate, setCustomStartDate] = useState('');
    const [customEndDate, setCustomEndDate] = useState('');

    const getDateRange = (): { start: Date; end: Date } => {
        const end = new Date();
        end.setHours(23, 59, 59, 999);
        const start = new Date();
        start.setHours(0, 0, 0, 0);

        if (selectedPreset === 'custom' && customStartDate && customEndDate) {
            const s = parseLocalDate(customStartDate);
            s.setHours(0, 0, 0, 0);
            const e = parseLocalDate(customEndDate);
            e.setHours(23, 59, 59, 999);
            if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
                return s <= e ? { start: s, end: e } : { start: e, end: s };
            }
        }

        switch (selectedPreset) {
            case '7d':
                start.setDate(end.getDate() - 7);
                break;
            case '1m':
                start.setMonth(end.getMonth() - 1);
                break;
            case '3m':
                start.setMonth(end.getMonth() - 3);
                break;
            case '1y':
                start.setFullYear(end.getFullYear() - 1);
                break;
            case '6m':
            default:
                start.setMonth(end.getMonth() - 6);
                break;
        }

        return { start, end };
    };

    const chartData = useMemo(() => {
        const { start, end } = getDateRange();
        const diffTime = Math.max(0, end.getTime() - start.getTime());
        const diffDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

        // Determine aggregation level
        let aggregation: 'daily' | 'weekly' | 'monthly' = 'monthly';
        if (diffDays <= 30) aggregation = 'daily';
        else if (diffDays <= 90) aggregation = 'weekly';

        const dataMap: Record<string, { label: string; value: number }> = {};

        // Initialize periods
        if (aggregation === 'monthly') {
            const months = Math.max(1, Math.ceil(diffDays / 30));
            for (let i = months - 1; i >= 0; i--) {
                const d = new Date(end.getFullYear(), end.getMonth() - i, 1);
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                const label = d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
                dataMap[key] = { label, value: 0 };
            }
        } else if (aggregation === 'weekly') {
            const weeks = Math.max(1, Math.ceil(diffDays / 7));
            for (let i = weeks - 1; i >= 0; i--) {
                const weekLabel = `Week ${weeks - i}`;
                dataMap[weekLabel] = { label: weekLabel, value: 0 };
            }
        } else {
            // Daily
            for (let i = diffDays - 1; i >= 0; i--) {
                const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                dataMap[key] = { label, value: 0 };
            }
        }

        // Aggregate sales
        const totalWeeks = Math.max(1, Math.ceil(diffDays / 7));
        sales.forEach(sale => {
            const saleDate = parseLocalDate(sale.date);
            if (Number.isNaN(saleDate.getTime())) return;
            if (saleDate >= start && saleDate <= end) {
                let key: string;
                if (aggregation === 'monthly') {
                    key = `${saleDate.getFullYear()}-${String(saleDate.getMonth() + 1).padStart(2, '0')}`;
                } else if (aggregation === 'weekly') {
                    const weeksDiff = Math.floor((end.getTime() - saleDate.getTime()) / (7 * 24 * 60 * 60 * 1000));
                    const weekNum = Math.max(1, Math.min(totalWeeks, totalWeeks - weeksDiff));
                    key = `Week ${weekNum}`;
                } else {
                    key = `${saleDate.getFullYear()}-${String(saleDate.getMonth() + 1).padStart(2, '0')}-${String(saleDate.getDate()).padStart(2, '0')}`;
                }

                if (dataMap[key] !== undefined) {
                    dataMap[key].value += Number(sale.amount) || 0;
                }
            }
        });

        return Object.values(dataMap).map(({ label, value }) => ({ name: label, value }));
    }, [sales, selectedPreset, customStartDate, customEndDate]);

    const presetButtons: { label: string; value: DatePreset }[] = [
        { label: '7 Days', value: '7d' },
        { label: '1 Month', value: '1m' },
        { label: '3 Months', value: '3m' },
        { label: '6 Months', value: '6m' },
        { label: '1 Year', value: '1y' },
        { label: 'Custom', value: 'custom' },
    ];

    return (
        <div className="card-base p-6 h-full flex flex-col">
            <div className="flex flex-col gap-3 mb-5">
                <div className="flex flex-wrap justify-between items-start gap-3">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">Sales Trend</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Time-series revenue trajectory</p>
                    </div>

                    {/* Segmented Preset Bar */}
                    <div className="inline-flex flex-wrap gap-1 bg-slate-100 dark:bg-slate-900/80 p-1 rounded-lg border border-slate-200/80 dark:border-slate-800">
                        {presetButtons.map(({ label, value }) => (
                            <button
                                key={value}
                                onClick={() => setSelectedPreset(value)}
                                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${selectedPreset === value
                                    ? 'bg-[#0F4C81] dark:bg-blue-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                                    }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Custom Date Inputs */}
                {selectedPreset === 'custom' && (
                    <div className="flex flex-wrap gap-2 items-center">
                        <input
                            type="date"
                            value={customStartDate}
                            onChange={(e) => setCustomStartDate(e.target.value)}
                            className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        />
                        <span className="text-xs text-slate-500">to</span>
                        <input
                            type="date"
                            value={customEndDate}
                            onChange={(e) => setCustomEndDate(e.target.value)}
                            className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        />
                    </div>
                )}
            </div>

            {isAnalyticsLoading ? (
                <div className="h-[300px] w-full flex items-center justify-center">
                    <div className="animate-pulse flex flex-col items-center gap-4">
                        <div className="h-40 w-full flex items-end gap-2">
                            {[40, 70, 45, 90, 65, 80, 50, 100].map((h, i) => (
                                <div key={i} className="w-10 bg-slate-200 dark:bg-slate-700 rounded-t-sm" style={{ height: `${h}%` }}></div>
                            ))}
                        </div>
                        <span className="text-sm text-slate-500">Loading sales data...</span>
                    </div>
                </div>
            ) : (
                <div className="h-[300px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" opacity={0.5} />
                        <XAxis
                            dataKey="name"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#94a3b8', fontSize: 12 }}
                            dy={10}
                        />
                        <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#94a3b8', fontSize: 12 }}
                            tickFormatter={(value) => formatLakhsAxis(Number(value))}
                        />
                        <Tooltip
                            cursor={{ fill: 'transparent' }}
                            contentStyle={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-color)',
                                color: 'var(--text-primary)',
                                borderRadius: '0.5rem',
                                boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
                            }}
                            itemStyle={{ color: 'var(--text-primary)' }}
                            formatter={(value: any) => [formatINR(Number(value || 0)), 'Sales']}
                        />
                        <Bar dataKey="value" radius={[4, 4, 0, 0]} barSize={40}>
                            {chartData.map((_, index) => (
                                <Cell key={`cell-${index}`} fill="url(#colorGradient)" />
                            ))}
                        </Bar>
                        <defs>
                            <linearGradient id="colorGradient" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.8} />
                                <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0.4} />
                            </linearGradient>
                        </defs>
                    </BarChart>
                </ResponsiveContainer>
            </div>
            )}
        </div>
    );
};

export default SalesTrendChart;

