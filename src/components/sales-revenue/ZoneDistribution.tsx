'use client';

import React, { useMemo } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { useApp } from '../../contexts/AppContext';

const ZONE_MAP: Record<string, string> = {
  'karnataka': 'South Zone', 'tamil nadu': 'South Zone', 'kerala': 'South Zone', 'andhra pradesh': 'South Zone', 'telangana': 'South Zone', 'puducherry': 'South Zone',
  'maharashtra': 'West Zone', 'gujarat': 'West Zone', 'goa': 'West Zone', 'rajasthan': 'West Zone',
  'delhi': 'North Zone', 'haryana': 'North Zone', 'punjab': 'North Zone', 'uttar pradesh': 'North Zone', 'uttarakhand': 'North Zone', 'himachal pradesh': 'North Zone', 'jammu and kashmir': 'North Zone', 'chandigarh': 'North Zone',
  'west bengal': 'East Zone', 'odisha': 'East Zone', 'bihar': 'East Zone', 'jharkhand': 'East Zone', 'assam': 'East Zone',
  'madhya pradesh': 'Central Zone', 'chhattisgarh': 'Central Zone'
};

const ZONE_COLORS: Record<string, string> = {
  'South Zone': '#5B5FFF',
  'West Zone': '#8B5FFF',
  'North Zone': '#B5A0FF',
  'East Zone': '#D4C9FF',
  'Central Zone': '#10B981',
  'Other': '#94A3B8'
};

export default function ZoneDistribution({ filteredCustomers }: { filteredCustomers?: import('../../types').Customer[] }) {
  const { customers: allCustomers } = useApp();
  const customers = filteredCustomers ?? allCustomers;

  const zoneData = useMemo(() => {
    const totals: Record<string, number> = {};
    let grandTotal = 0;

    customers.forEach(c => {
      const val = c.salesThisMonth || 0;
      if (val <= 0) return;
      const zone = ZONE_MAP[(c.state || '').trim().toLowerCase()] || 'Other';
      totals[zone] = (totals[zone] || 0) + val;
      grandTotal += val;
    });

    if (grandTotal === 0) return [];

    const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    let rem = 100;
    return sorted.map(([name, val], idx) => {
      const pct = idx === sorted.length - 1 ? rem : Math.round((val / grandTotal) * 100);
      rem -= pct;
      return { name, value: Math.max(0, pct), fill: ZONE_COLORS[name] || '#94A3B8' };
    });
  }, [customers]);

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <h3 className="text-lg font-bold text-foreground mb-1">Zone Distribution</h3>
      <p className="text-sm text-muted-foreground mb-6">Revenue split across zones</p>

      {zoneData.length === 0 ? (
        <div className="h-[280px] flex items-center justify-center text-sm text-muted-foreground">
          No regional sales recorded this month.
        </div>
      ) : (
        <>
          <div className="flex flex-col items-center justify-center">
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={zoneData}
                  cx="50%"
                  cy="50%"
                  innerRadius={70}
                  outerRadius={110}
                  paddingAngle={2}
                  dataKey="value"
                >
                  {zoneData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip formatter={(val: any) => [`${val ?? 0}%`, 'Share']} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-6 space-y-3">
            {zoneData.map((item, index) => (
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
