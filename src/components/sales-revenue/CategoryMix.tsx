'use client';

import React, { useMemo } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { useApp } from '../../contexts/AppContext';

const PALETTE = ['#5B5FFF', '#8B5FFF', '#B5A0FF', '#D4C9FF', '#E2E8F0'];

export default function CategoryMix() {
  const { products } = useApp();

  const categoryData = useMemo(() => {
    const counts: Record<string, number> = {};
    products.forEach(p => {
      const seg = p.segment?.trim() || 'Other';
      counts[seg] = (counts[seg] || 0) + 1;
    });

    const total = Object.values(counts).reduce((s, v) => s + v, 0);
    if (total === 0) return [];

    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const top4 = sorted.slice(0, 4);
    const restCount = sorted.slice(4).reduce((s, [, c]) => s + c, 0);
    if (restCount > 0) top4.push(['Other', restCount]);

    // Normalize percentages so they sum cleanly to 100%
    let remainingPct = 100;
    return top4.map(([name, count], idx) => {
      const pct = idx === top4.length - 1 ? remainingPct : Math.round((count / total) * 100);
      remainingPct -= pct;
      return { name, value: Math.max(0, pct), fill: PALETTE[idx % PALETTE.length] };
    });
  }, [products]);

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <h3 className="text-lg font-bold text-foreground mb-1">Category Mix</h3>
      <p className="text-sm text-muted-foreground mb-6">Catalog share by therapeutic segment</p>

      {categoryData.length === 0 ? (
        <div className="h-[280px] flex items-center justify-center text-sm text-muted-foreground">
          Add products to view therapeutic segment mix.
        </div>
      ) : (
        <>
          <div className="flex flex-col items-center justify-center">
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={categoryData}
                  cx="50%"
                  cy="50%"
                  innerRadius={70}
                  outerRadius={110}
                  paddingAngle={2}
                  dataKey="value"
                >
                  {categoryData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip formatter={(val: any) => [`${val ?? 0}%`, 'Share']} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-6 space-y-3">
            {categoryData.map((item, index) => (
              <div key={index} className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: item.fill }}
                  ></div>
                  <span className="text-sm text-foreground">{item.name}</span>
                </div>
                <span className="text-sm font-semibold text-foreground">{item.value}%</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
