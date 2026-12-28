import React, { useMemo, useState } from 'react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { BarChart3, Calendar } from 'lucide-react';
import { formatINR, formatLakh } from '../crm-dashboard/format';
import type { Invoice, Sale } from '../../types';

type RangePreset = '3M' | '6M' | '1Y' | 'CUSTOM';

interface AverageSaleMiniChartCardProps {
  customerSales: Sale[];
  customerInvoices: Invoice[];
}

function monthKeyFromDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabelFromKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, 1);
  return d.toLocaleString('en-IN', { month: 'short' });
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const AverageSaleMiniChartCard: React.FC<AverageSaleMiniChartCardProps> = ({
  customerSales,
  customerInvoices,
}) => {
  const now = useMemo(() => new Date(), []);
  const [preset, setPreset] = useState<RangePreset>('6M');
  const [customFrom, setCustomFrom] = useState(() =>
    toIsoDate(new Date(now.getFullYear(), now.getMonth() - 5, 1)),
  );
  const [customTo, setCustomTo] = useState(() => toIsoDate(now));

  const series = useMemo(() => {
    const start =
      preset === 'CUSTOM' && customFrom
        ? new Date(`${customFrom}T00:00:00`)
        : new Date(
            now.getFullYear(),
            now.getMonth() - (preset === '3M' ? 2 : preset === '1Y' ? 11 : 5),
            1,
          );
    const end =
      preset === 'CUSTOM' && customTo
        ? new Date(`${customTo}T23:59:59`)
        : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

    const monthMap = new Map<string, number>();
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    let safety = 0;
    while (cursor <= end && safety < 36) {
      monthMap.set(monthKeyFromDate(cursor), 0);
      cursor.setMonth(cursor.getMonth() + 1);
      safety++;
    }

    // Use invoices (excluding superseded) + sales fallback without double-counting
    const activeInvoices = customerInvoices.filter(
      (i) => !i.isSuperseded && i.reconciliationSource !== 'SUPERSEDED_BY_MARG',
    );
    const activeSales = customerSales.filter((s) => !s.isSuperseded);
    const hasSalesInWindow = activeSales.some((s) => {
      const ms = new Date(s.date).getTime();
      return !Number.isNaN(ms) && ms >= start.getTime() && ms <= end.getTime();
    });

    if (hasSalesInWindow) {
      activeSales.forEach((s) => {
        const d = new Date(s.date);
        if (Number.isNaN(d.getTime()) || d < start || d > end) return;
        const k = monthKeyFromDate(d);
        if (monthMap.has(k)) monthMap.set(k, (monthMap.get(k) || 0) + (Number(s.amount) || 0));
      });
    } else {
      activeInvoices.forEach((inv) => {
        const d = new Date(inv.date);
        if (Number.isNaN(d.getTime()) || d < start || d > end) return;
        const k = monthKeyFromDate(d);
        if (monthMap.has(k)) monthMap.set(k, (monthMap.get(k) || 0) + (Number(inv.totalAmount) || 0));
      });
    }

    const points = Array.from(monthMap.entries()).map(([key, amount]) => ({
      key,
      label: monthLabelFromKey(key),
      amount: Math.round(amount),
    }));

    const total = points.reduce((s, p) => s + p.amount, 0);
    const avg = points.length > 0 ? Math.round(total / points.length) : 0;
    return { points, total, avg, monthCount: points.length };
  }, [preset, customFrom, customTo, now, customerSales, customerInvoices]);

  const currentMonthKey = monthKeyFromDate(now);

  return (
    <section className="rounded-xl border border-border bg-card p-3.5 shadow-sm flex flex-col justify-between gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400">
            <BarChart3 className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {preset === 'CUSTOM' ? `Custom (${series.monthCount}M)` : `${preset}`} Average Monthly Sale
            </p>
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-bold font-mono tabular-nums text-foreground">
                {formatLakh(series.avg)}/mo
              </span>
              <span className="text-[10px] text-muted-foreground tabular-nums">
                Total: {formatLakh(series.total)}
              </span>
            </div>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-[10px]">
          {(['3M', '6M', '1Y', 'CUSTOM'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setPreset(opt)}
              className={`rounded px-2 py-1 font-semibold transition-colors cursor-pointer ${
                preset === opt
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {opt === 'CUSTOM' ? 'Custom' : opt}
            </button>
          ))}
        </div>
      </div>

      {preset === 'CUSTOM' && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <Calendar className="h-3 w-3 text-muted-foreground" />
          <input
            type="date"
            value={customFrom}
            onChange={(e) => setCustomFrom(e.target.value)}
            className="rounded border border-input bg-background px-2 py-0.5 text-[11px] text-foreground"
          />
          <span className="text-muted-foreground">to</span>
          <input
            type="date"
            value={customTo}
            onChange={(e) => setCustomTo(e.target.value)}
            className="rounded border border-input bg-background px-2 py-0.5 text-[11px] text-foreground"
          />
        </div>
      )}

      <div className="h-[92px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={series.points} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
            <XAxis
              dataKey="label"
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              formatter={(value: any) => [formatINR(Number(value) || 0), 'Billed']}
              contentStyle={{
                backgroundColor: 'var(--card)',
                borderColor: 'var(--border)',
                borderRadius: '8px',
                fontSize: '11px',
                color: 'var(--foreground)',
              }}
            />
            <Bar dataKey="amount" radius={[4, 4, 0, 0]} maxBarSize={26}>
              {series.points.map((pt) => (
                <Cell
                  key={pt.key}
                  fill={pt.key === currentMonthKey ? '#2563eb' : pt.amount > 0 ? '#60a5fa' : '#94a3b8'}
                  fillOpacity={pt.amount > 0 ? 0.9 : 0.25}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
};
