import React, { useMemo } from 'react';
import { useApp } from '../../contexts/AppContext';
import { formatINR } from '../../lib/currencyFormat';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';

export function TopClients() {
  const drilldown = useAnalyticsDrilldown();
  const { customers } = useApp();

  const topClients = useMemo(() => {
    return [...customers]
      .filter((c) => (c.salesThisMonth || 0) > 0)
      .sort((a, b) => (b.salesThisMonth || 0) - (a.salesThisMonth || 0))
      .slice(0, 5);
  }, [customers]);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Top Franchise Partners</h3>
        <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
          Current Month
        </span>
      </div>

      <div className="space-y-3">
        {topClients.map((client, idx) => (
          <div
            key={client.id}
            onClick={() => drilldown?.openDrilldown({ kind: 'partner', customer: client })}
            className="flex items-center justify-between p-4 hover:bg-slate-50 dark:hover:bg-[#141e33] rounded-lg transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-8 h-8 bg-yellow-100 dark:bg-yellow-900/40 rounded-full flex items-center justify-center font-bold text-yellow-700 dark:text-yellow-300 text-sm shrink-0">
                {idx + 1}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 dark:text-slate-100 text-sm truncate">{client.firmName || client.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{client.district ? `${client.district}, ${client.state}` : client.state}</p>
              </div>
            </div>
            <p className="font-bold font-mono text-slate-900 dark:text-slate-100 shrink-0 ml-2">{formatINR(client.salesThisMonth || 0)}</p>
          </div>
        ))}
        {topClients.length === 0 && (
          <p className="text-sm text-slate-500 text-center py-6">No billed partner sales this month yet.</p>
        )}
      </div>
    </div>
  );
}

export default TopClients;
