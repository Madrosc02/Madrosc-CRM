import React, { useMemo } from 'react';
import { Customer } from '../../types';
import {
    ResponsiveContainer,
    ScatterChart,
    Scatter,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Cell,
    ReferenceLine,
    Label,
} from 'recharts';
import { useApp } from '../../contexts/AppContext';
import { formatINR, formatLakhs, formatLakhsAxis } from '../../lib/currencyFormat';
import { analyzeUnifiedClientRisks } from '../../lib/analyticsHubEngine';

interface CreditRiskExposureProps {
    customers: Customer[];
}

const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
        const data = payload[0].payload;
        return (
            <div className="bg-white dark:bg-gray-800 p-3 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700">
                <p className="font-bold text-gray-900 dark:text-white mb-2">{data.name}</p>
                <div className="space-y-1 text-sm">
                    <p className="text-gray-600 dark:text-gray-300">
                        <span className="font-medium">Tier:</span> {data.tier}
                    </p>
                    <p className="text-gray-600 dark:text-gray-300">
                        <span className="font-medium">Avg Monthly Billing:</span> {formatINR(data.x)}
                    </p>
                    <p className="text-red-600 dark:text-red-400">
                        <span className="font-medium">Outstanding:</span> {formatINR(data.y)}
                    </p>
                    {data.overdue31Plus > 0 && (
                        <p className="text-rose-600 dark:text-rose-400">
                            <span className="font-medium">Overdue (31d+):</span> {formatINR(data.overdue31Plus)}
                        </p>
                    )}
                    <p className="text-amber-600 dark:text-amber-400 font-bold mt-1">
                        Risk Score: {data.riskScore}% ({data.riskLevel}) · {data.daysSinceLastOrder}d since order
                    </p>
                </div>
            </div>
        );
    }
    return null;
};

const CreditRiskExposure: React.FC<CreditRiskExposureProps> = ({ customers }) => {
    const { invoices, allPayments, openDetailModal } = useApp();

    const riskProfiles = useMemo(() => {
        return analyzeUnifiedClientRisks({
            customers,
            invoices,
            payments: allPayments,
        });
    }, [customers, invoices, allPayments]);

    const data = useMemo(() => {
        return riskProfiles
            .filter(r => r.outstandingBalance > 0 || r.avgMonthlyBilling > 0 || r.riskLevel === 'High')
            .map(r => ({
                id: r.customerId,
                name: r.customerName,
                tier: r.tier,
                x: r.avgMonthlyBilling,
                y: r.outstandingBalance,
                overdue31Plus: r.overdue31Plus,
                daysSinceLastOrder: r.daysSinceLastOrder,
                riskRatio: r.riskRatio,
                riskScore: r.riskScore,
                riskLevel: r.riskLevel,
                customer: r.customer,
            }));
    }, [riskProfiles]);

    const highRiskCount = riskProfiles.filter(r => r.riskLevel === 'High').length;
    const totalOutstanding = riskProfiles.reduce((sum, r) => sum + r.outstandingBalance, 0);
    const totalMonthlyBilling = riskProfiles.reduce((sum, r) => sum + r.avgMonthlyBilling, 0);

    const { maxX, maxY, thresholdEndX, thresholdEndY } = useMemo(() => {
        const rawMaxX = Math.max(100000, ...data.map(d => d.x));
        const rawMaxY = Math.max(100000, ...data.map(d => d.y));
        const paddedX = Math.ceil((rawMaxX * 1.1) / 50000) * 50000;
        const paddedY = Math.ceil((rawMaxY * 1.15) / 50000) * 50000;
        // Clamp diagonal y = 1.5 * x within visible chart bounds
        const endX = Math.min(paddedX, Math.round(paddedY / 1.5));
        const endY = Math.round(endX * 1.5);
        return {
            maxX: paddedX,
            maxY: paddedY,
            thresholdEndX: endX,
            thresholdEndY: endY,
        };
    }, [data]);

    return (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs overflow-hidden relative">
            <div className="flex flex-col xl:flex-row xl:items-start justify-between mb-6 gap-6 relative z-10">
                <div className="flex-1">
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-3 tracking-tight">
                        <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200/80 dark:bg-amber-950/40 dark:border-amber-800/50 flex items-center justify-center text-amber-600 dark:text-amber-400">
                            <i className="fas fa-hand-holding-usd text-base"></i>
                        </div>
                        Credit Risk &amp; Exposure Analysis
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-2xl">
                        Unified risk scoring combining days since last order and overdue receivable aging (31d+). Partners above the 1.5× threshold line carry elevated credit exposure.
                    </p>
                </div>

                {/* Summary Metrics (Soft Pastel Enterprise Cards) */}
                <div className="flex flex-wrap gap-3 shrink-0">
                    <div className="bg-rose-50/70 dark:bg-rose-950/25 p-3 rounded-xl border border-rose-200/70 dark:border-rose-800/40 min-w-[140px]">
                        <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider mb-1">Total Exposure</div>
                        <div className="text-lg font-bold text-rose-700 dark:text-rose-300 tabular-nums">{formatLakhs(totalOutstanding)}</div>
                    </div>
                    <div className="bg-emerald-50/70 dark:bg-emerald-950/25 p-3 rounded-xl border border-emerald-200/70 dark:border-emerald-800/40 min-w-[140px]">
                        <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider mb-1">Avg Monthly Billing</div>
                        <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">{formatLakhs(totalMonthlyBilling)}</div>
                    </div>
                    <div className="bg-amber-50/90 dark:bg-amber-950/35 p-3 rounded-xl border border-amber-200/80 dark:border-amber-800/50 min-w-[140px]">
                        <div className="text-[10px] font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wider mb-1">High Risk Accounts</div>
                        <div className="text-lg font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2 tabular-nums">
                            {highRiskCount} <i className="fas fa-exclamation-circle text-sm text-amber-600 dark:text-amber-400"></i>
                        </div>
                    </div>
                </div>
            </div>

            <div className="h-[440px] w-full bg-slate-50/50 dark:bg-slate-800/30 rounded-xl p-4 border border-slate-200/70 dark:border-slate-800">
                {data.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-slate-400">
                        No billing or receivable exposure data available for selected filters.
                    </div>
                ) : (
                    <ResponsiveContainer width="100%" height="100%">
                        <ScatterChart margin={{ top: 20, right: 24, bottom: 32, left: 32 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" opacity={0.4} vertical={false} />
                            <XAxis
                                type="number"
                                dataKey="x"
                                domain={[0, maxX]}
                                name="Avg. Monthly Billing"
                                tickFormatter={formatLakhsAxis}
                                stroke="#64748b"
                                axisLine={{ stroke: '#cbd5e1' }}
                                tickLine={false}
                                tick={{ fontSize: 11, fontWeight: 500, fill: '#64748b' }}
                            >
                                <Label
                                    value="Avg. Monthly Billing ₹"
                                    position="insideBottom"
                                    offset={-20}
                                    style={{ fill: '#475569', fontSize: 12, fontWeight: 600 }}
                                />
                            </XAxis>
                            <YAxis
                                type="number"
                                dataKey="y"
                                domain={[0, maxY]}
                                name="Current Outstanding"
                                tickFormatter={formatLakhsAxis}
                                stroke="#64748b"
                                axisLine={{ stroke: '#cbd5e1' }}
                                tickLine={false}
                                tick={{ fontSize: 11, fontWeight: 500, fill: '#64748b' }}
                            >
                                <Label
                                    value="Current Outstanding ₹"
                                    angle={-90}
                                    position="insideLeft"
                                    offset={-16}
                                    style={{ textAnchor: 'middle', fill: '#475569', fontSize: 12, fontWeight: 600 }}
                                />
                            </YAxis>
                            <Tooltip content={<CustomTooltip />} cursor={{ strokeDasharray: '3 3', stroke: '#cbd5e1' }} />
                            {thresholdEndX > 0 && (
                                <ReferenceLine
                                    segment={[
                                        { x: 0, y: 0 },
                                        { x: thresholdEndX, y: thresholdEndY },
                                    ]}
                                    stroke="#f59e0b"
                                    strokeWidth={1.75}
                                    strokeDasharray="6 4"
                                    strokeOpacity={0.8}
                                    label={{
                                        value: '1.5× Credit Exposure Threshold',
                                        position: 'insideTopRight',
                                        fill: '#b45309',
                                        fontSize: 11,
                                        fontWeight: 600,
                                    }}
                                />
                            )}
                            <Scatter
                                name="Partners"
                                data={data}
                                onClick={(dataPoint: any) => {
                                    const c = dataPoint?.payload?.customer || dataPoint?.customer;
                                    if (c) openDetailModal(c, 'invoices');
                                }}
                            >
                                {data.map((entry, index) => {
                                    let color = '#3b82f6'; // blue
                                    let strokeColor = '#2563eb';

                                    if (entry.riskLevel === 'High') {
                                        color = '#ef4444'; // red
                                        strokeColor = '#dc2626';
                                    } else if (entry.riskLevel === 'Medium') {
                                        color = '#f59e0b'; // amber
                                        strokeColor = '#d97706';
                                    } else if (entry.x > 50000 && entry.riskRatio < 0.2) {
                                        color = '#10b981'; // emerald
                                        strokeColor = '#059669';
                                    }

                                    return (
                                        <Cell
                                            key={`cell-${index}`}
                                            fill={color}
                                            fillOpacity={0.78}
                                            stroke={strokeColor}
                                            strokeWidth={2}
                                            className="cursor-pointer hover:opacity-100 transition-opacity"
                                        />
                                    );
                                })}
                            </Scatter>
                        </ScatterChart>
                    </ResponsiveContainer>
                )}
            </div>

            {/* Unified Legend */}
            <div className="mt-6 flex flex-wrap gap-3 justify-center">
                <div className="flex items-center gap-2 px-3 py-1.5 bg-white/80 dark:bg-gray-800/80 rounded-full border border-red-100 dark:border-red-900/30 text-xs font-semibold text-gray-700 dark:text-gray-300 shadow-sm">
                    <div className="w-3 h-3 rounded-full bg-red-500 border border-red-600 shadow-[0_0_8px_rgba(239,68,68,0.5)]"></div>
                    High Risk (Order Gap / 31d+ Overdue)
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-white/80 dark:bg-gray-800/80 rounded-full border border-orange-100 dark:border-orange-900/30 text-xs font-semibold text-gray-700 dark:text-gray-300 shadow-sm">
                    <div className="w-3 h-3 rounded-full bg-orange-500 border border-orange-600"></div>
                    Medium Risk (Watchlist)
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-white/80 dark:bg-gray-800/80 rounded-full border border-blue-100 dark:border-blue-900/30 text-xs font-semibold text-gray-700 dark:text-gray-300 shadow-sm">
                    <div className="w-3 h-3 rounded-full bg-blue-500 border border-blue-600"></div>
                    Healthy
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-white/80 dark:bg-gray-800/80 rounded-full border border-emerald-100 dark:border-emerald-900/30 text-xs font-semibold text-gray-700 dark:text-gray-300 shadow-sm">
                    <div className="w-3 h-3 rounded-full bg-emerald-500 border border-emerald-600"></div>
                    Low Risk / High Volume
                </div>
            </div>
        </div>
    );
};

export default CreditRiskExposure;
