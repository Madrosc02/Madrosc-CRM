import React, { useMemo } from 'react';
import { Treemap, ResponsiveContainer, Tooltip } from 'recharts';
import { useApp } from '../../contexts/AppContext';
import { formatINR } from '../../lib/currencyFormat';
import { resolveMasterStateName } from '../../data/indianStatesAndDistricts';

const GeographicHeatmap: React.FC = () => {
    const { customers } = useApp();

    const data = useMemo(() => {
        const stateMap = new Map<string, number>();

        customers.forEach(customer => {
            if (customer.salesThisMonth > 0) {
                const state = resolveMasterStateName(customer.state) || 'Unknown';
                stateMap.set(state, (stateMap.get(state) || 0) + customer.salesThisMonth);
            }
        });

        if (stateMap.size === 0) {
            customers.forEach(customer => {
                const state = resolveMasterStateName(customer.state) || 'Unknown';
                stateMap.set(state, (stateMap.get(state) || 0) + (customer.avg6MoSales || 1));
            });
        }

        return Array.from(stateMap.entries())
            .map(([name, value]) => ({ name, value }))
            .sort((a, b) => b.value - a.value);
    }, [customers]);

    const COLORS = ['#0F4C81', '#1D4ED8', '#0284C7', '#0D9488', '#334155', '#475569'];

    const CustomizedContent = (props: any) => {
        const { depth, x, y, width, height, index, name } = props;
        if (depth === 0) return null;

        return (
            <g>
                <rect
                    x={x}
                    y={y}
                    width={width}
                    height={height}
                    rx={4}
                    style={{
                        fill: depth < 2 ? COLORS[index % COLORS.length] : 'rgba(255,255,255,0)',
                        stroke: 'var(--card)',
                        strokeWidth: 2,
                    }}
                />
                {width > 55 && height > 32 && (
                    <text
                        x={x + width / 2}
                        y={y + height / 2 + 4}
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize={12}
                        fontWeight="600"
                    >
                        {name}
                    </text>
                )}
            </g>
        );
    };

    return (
        <div className="card-base p-6 h-full flex flex-col">
            <div className="flex items-center justify-between mb-4">
                <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">Regional Sales Distribution</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">State-wise active revenue concentration</p>
                </div>
            </div>

            {data.length > 0 ? (
                <div className="flex-grow w-full min-h-[290px]">
                    <ResponsiveContainer width="100%" height="100%">
                        <Treemap
                            data={data}
                            dataKey="value"
                            aspectRatio={4 / 3}
                            stroke="var(--card)"
                            content={<CustomizedContent />}
                        >
                            <Tooltip
                                formatter={(value: any) => [formatINR(Number(value || 0)), 'Sales Volume']}
                                contentStyle={{
                                    borderRadius: '0.75rem',
                                    border: '1px solid var(--border-color)',
                                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.25)',
                                    backgroundColor: 'var(--bg-surface)',
                                    color: 'var(--text-primary)',
                                }}
                                itemStyle={{ color: 'var(--text-primary)' }}
                            />
                        </Treemap>
                    </ResponsiveContainer>
                </div>
            ) : (
                <div className="flex-grow flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                    No regional data available yet.
                </div>
            )}
        </div>
    );
};

export default GeographicHeatmap;
