import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, PhoneCall, TrendingDown } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatINR } from '../../lib/currencyFormat';

interface ChurnAlertRow {
  customer_id: string;
  firm_name: string;
  assigned_executive: string;
  alert_type: 'Broken Reorder Rhythm' | 'Wallet-Share Drop';
  days_since_last_order: number;
  avg_reorder_days: number;
  avg_6m_monthly_sale: number;
  recent_monthly_sale: number;
  drop_pct: number;
  last_order_date: string;
}

type ChurnFilter = 'ALL' | 'Broken Reorder Rhythm' | 'Wallet-Share Drop';

/**
 * PHASE 6A: Silent Partner Churn Radar on Partner CRM Dashboard.
 * Powered by fetch_silent_partner_churn_alerts() RPC.
 */
export const SilentPartnerChurnRadarCard: React.FC = () => {
  const navigate = useNavigate();
  const [rows, setRows] = useState<ChurnAlertRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ChurnFilter>('ALL');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('fetch_silent_partner_churn_alerts');
        if (!cancelled && !error && Array.isArray(data)) {
          setRows(data as ChurnAlertRow[]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(
    () => (filter === 'ALL' ? rows : rows.filter((r) => r.alert_type === filter)),
    [rows, filter],
  );

  return (
    <div className="card-base overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400">
            <TrendingDown className="size-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-foreground">
              Silent Partner Churn Radar ({rows.length})
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Flags Broken Reorder Rhythm &amp; Wallet-Share Drops (&ge;35% vs 6M avg)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'ALL', label: 'All Alerts' },
              { id: 'Broken Reorder Rhythm', label: 'Broken Reorder Rhythm' },
              { id: 'Wallet-Share Drop', label: 'Wallet-Share Drop (>35%)' },
            ] as { id: ChurnFilter; label: string }[]
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilter(pill.id)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors cursor-pointer ${
                filter === pill.id
                  ? 'bg-rose-600 text-white'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-center text-xs text-muted-foreground">
          Scanning live invoice rhythms...
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-6 text-center text-xs text-muted-foreground">
          All active partners are ordering smoothly on rhythm.
        </div>
      ) : (
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground border-b border-border sticky top-0">
              <tr>
                <th className="px-4 py-2 text-left font-bold">Client Firm</th>
                <th className="px-3 py-2 text-left font-bold">Executive</th>
                <th className="px-3 py-2 text-left font-bold">Alert</th>
                <th className="px-3 py-2 text-right font-bold">Silent / Drop</th>
                <th className="px-3 py-2 text-right font-bold">6M Avg Sale</th>
                <th className="px-4 py-2 text-right font-bold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((row) => (
                <tr key={row.customer_id} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5 font-bold text-foreground">{row.firm_name}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {row.assigned_executive || 'Unassigned'}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        row.alert_type === 'Broken Reorder Rhythm'
                          ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <AlertTriangle className="size-2.5" />
                      {row.alert_type}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                    {row.alert_type === 'Broken Reorder Rhythm'
                      ? `${row.days_since_last_order}d silent`
                      : `-${Math.round(row.drop_pct)}%`}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-foreground">
                    {formatINR(Number(row.avg_6m_monthly_sale) || 0)}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => navigate(`/call-mode?customerId=${row.customer_id}`)}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                    >
                      <PhoneCall className="size-3" />
                      Dial in Call Mode
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
