'use client';

import { useMemo } from 'react';
import { Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { useAnalyticsData } from '../../hooks/useAnalyticsData';
import { formatINR, formatLakhs, formatLakhsAxis } from '../../lib/currencyFormat';

export default function RevenueVsTarget() {
  const { revenueOverview } = useAnalyticsData();

  const chartData = useMemo(() => {
    return revenueOverview.map((d) => ({
      month: d.month,
      actual: d.actual,
      target: d.target,
    }));
  }, [revenueOverview]);

  const latest = chartData[chartData.length - 1];

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <h3 className="text-lg font-bold text-foreground mb-1">Revenue vs Target</h3>
      <p className="text-sm text-muted-foreground mb-6">Monthly billed revenue compared to authoritative target</p>

      <ResponsiveContainer width="100%" height={350}>
        <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="colorActualRev" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#5B5FFF" stopOpacity={0.2} />
              <stop offset="95%" stopColor="#5B5FFF" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="month" stroke="var(--muted-foreground)" />
          <YAxis stroke="var(--muted-foreground)" tickFormatter={(v) => formatLakhsAxis(Number(v))} />
          <Tooltip
            contentStyle={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', borderRadius: '6px' }}
            formatter={(value: any, name: any) => [
              value === null || value === undefined
                ? 'No prior target'
                : formatINR(Number(value) || 0),
              name === 'actual' ? 'Actual' : 'Target',
            ]}
          />
          <Legend />
          <Area
            type="monotone"
            dataKey="actual"
            stroke="#5B5FFF"
            strokeWidth={2}
            fill="url(#colorActualRev)"
            name="Actual"
          />
          <Line
            type="monotone"
            dataKey="target"
            stroke="var(--muted-foreground)"
            strokeWidth={2}
            strokeDasharray="5 5"
            name="Target"
            connectNulls={false}
            dot={{ fill: 'var(--muted-foreground)', r: 4 }}
          />
        </AreaChart>
      </ResponsiveContainer>

      {latest && (
        <div className="mt-6 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
          <p className="text-sm text-blue-900 dark:text-blue-100 tabular-nums">
            <strong>{latest.month} Data:</strong> Target:{' '}
            {latest.target !== null && latest.target > 0 ? formatLakhs(latest.target) : 'No target recorded'} | Actual:{' '}
            {formatLakhs(latest.actual)}
          </p>
        </div>
      )}
    </div>
  );
}
