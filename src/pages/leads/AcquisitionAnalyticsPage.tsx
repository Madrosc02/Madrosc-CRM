import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  DollarSign,
  Filter,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import {
  getSpeedToLeadMinutes,
  LEAD_EXECUTIVES,
  LEAD_LOST_REASONS,
  LEAD_STAGES,
  STAGE_PROBABILITY_WEIGHTS,
} from '../../lib/leadsEngine';
import type { LeadSource } from '../../types';

type AnalyticsTabId = 'funnel' | 'channel_roi' | 'forecast' | 'coaching';

const TABS: {
  id: AnalyticsTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'funnel', label: 'Funnel & Velocity', icon: Filter },
  { id: 'channel_roi', label: 'Channel ROI & CAC', icon: DollarSign },
  { id: 'forecast', label: 'Weighted Forecast', icon: TrendingUp },
  { id: 'coaching', label: 'Executive Coaching & Lost Reasons', icon: UserCheck },
];

export const AcquisitionAnalyticsPage: React.FC = () => {
  const { leads, channelSpend, availableSources, upsertChannelSpend } = useLeads();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<AnalyticsTabId>('funnel');
  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const [spendDrafts, setSpendDrafts] = useState<Record<string, string>>({});

  const funnelRows = useMemo(() => {
    const total = Math.max(1, leads.length);
    return LEAD_STAGES.map((stage, idx) => {
      const list = leads.filter((l) => l.stage === stage);
      const val = list.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
      const avgReadiness =
        list.length > 0
          ? Math.round(list.reduce((s, l) => s + (l.readinessScore || 0), 0) / list.length)
          : 0;
      return {
        stage,
        shortStage:
          stage === 'Price List / Sample Kit Sent'
            ? 'Sample Sent'
            : stage === 'Pitching & Negotiation'
            ? 'Negotiation'
            : stage,
        count: list.length,
        pct: Math.round((list.length / total) * 100),
        value: val,
        avgReadiness,
        order: idx + 1,
      };
    });
  }, [leads]);

  const velocityStats = useMemo(() => {
    const speeds = leads.map((l) => getSpeedToLeadMinutes(l)).filter((m): m is number => m !== null);
    const under15 = speeds.filter((m) => m <= 15).length;
    const avgSpeed = speeds.length > 0 ? Math.round(speeds.reduce((a, b) => a + b, 0) / speeds.length) : 0;

    const converted = leads.filter((l) => l.stage === 'Converted' && l.convertedAt);
    const cycleDays = converted.map((l) =>
      Math.max(
        1,
        Math.round((new Date(l.convertedAt!).getTime() - new Date(l.createdAt).getTime()) / 86_400_000),
      ),
    );
    const avgCycleDays =
      cycleDays.length > 0 ? Math.round(cycleDays.reduce((a, b) => a + b, 0) / cycleDays.length) : 0;

    return {
      slaCompliancePct: speeds.length > 0 ? Math.round((under15 / speeds.length) * 100) : 0,
      avgSpeed,
      avgCycleDays,
    };
  }, [leads]);

  const channelRoiRows = useMemo(() => {
    const spendMap = new Map<LeadSource, number>();
    for (const row of channelSpend) {
      spendMap.set(row.source, (spendMap.get(row.source) || 0) + (row.spendAmount || 0));
    }

    return availableSources.map((source) => {
      const list = leads.filter((l) => l.source === source);
      const qualified = list.filter((l) => l.stage !== 'New' && l.stage !== 'Lost').length;
      const converted = list.filter((l) => l.stage === 'Converted');
      const convValue = converted.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
      const pipelineValue = list
        .filter((l) => l.stage !== 'Lost')
        .reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
      const spend = spendMap.get(source) ?? 0;
      const cac = converted.length > 0 ? Math.round(spend / converted.length) : spend;
      const roiMultiple = spend > 0 ? Math.round((convValue / spend) * 10) / 10 : 0;

      return {
        source,
        leads: list.length,
        qualified,
        convertedCount: converted.length,
        spend,
        cac,
        convValue,
        pipelineValue,
        roiMultiple,
      };
    });
  }, [leads, channelSpend, availableSources]);

  const forecastRows = useMemo(() => {
    return LEAD_STAGES.filter((s) => s !== 'Lost').map((stage) => {
      const list = leads.filter((l) => l.stage === stage);
      const rawVal = list.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
      const prob = STAGE_PROBABILITY_WEIGHTS[stage];
      const weightedVal = Math.round(rawVal * prob);
      return {
        stage,
        count: list.length,
        probPct: Math.round(prob * 100),
        rawVal,
        weightedVal,
      };
    });
  }, [leads]);

  const totalWeightedForecast = useMemo(
    () => forecastRows.reduce((s, r) => s + r.weightedVal, 0),
    [forecastRows],
  );
  const totalRawActiveAndConverted = useMemo(
    () => forecastRows.reduce((s, r) => s + r.rawVal, 0),
    [forecastRows],
  );

  const coachingRows = useMemo(() => {
    return LEAD_EXECUTIVES.map((exec) => {
      const mine = leads.filter((l) => l.assignedTo === exec);
      const attempts = mine.reduce((s, l) => s + (l.callAttempts || 0), 0);
      const connected = mine.reduce((s, l) => s + (l.callsConnected || 0), 0);
      const speeds = mine.map((l) => getSpeedToLeadMinutes(l)).filter((m): m is number => m !== null);
      const under15 = speeds.filter((m) => m <= 15).length;
      const converted = mine.filter((l) => l.stage === 'Converted' || l.convertedBy === exec);
      const avgReadiness =
        mine.length > 0
          ? Math.round(mine.reduce((s, l) => s + (l.readinessScore || 0), 0) / mine.length)
          : 0;

      return {
        exec,
        assigned: mine.length,
        attempts,
        connected,
        connectRate: attempts > 0 ? Math.round((connected / attempts) * 100) : 0,
        slaPct: speeds.length > 0 ? Math.round((under15 / speeds.length) * 100) : 0,
        avgReadiness,
        convertedCount: converted.length,
        convertedVal: converted.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0),
      };
    });
  }, [leads]);

  const lostReasonRows = useMemo(() => {
    const lostLeads = leads.filter((l) => l.stage === 'Lost');
    return LEAD_LOST_REASONS.map((reason) => {
      const list = lostLeads.filter((l) => (l.lostReason || 'Other') === reason);
      return {
        reason,
        count: list.length,
        lostValue: list.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0),
      };
    }).sort((a, b) => b.count - a.count);
  }, [leads]);

  const handleSaveSpend = async (source: LeadSource) => {
    const raw = spendDrafts[source];
    if (raw === undefined) return;
    const amount = Math.max(0, Number(raw) || 0);
    await upsertChannelSpend(currentMonthKey, source, amount);
    addToast(`Saved ${source} spend (${formatINR(amount)})`, 'success');
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Acquisition Analytics</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Institutional revenue intelligence: funnel conversion, channel CAC &amp; ROI, weighted forecast &amp; rep coaching
        </p>
      </div>

      {/* 4-Tab Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-card p-1.5 shadow-sm">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Icon className="size-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: FUNNEL & VELOCITY */}
      {activeTab === 'funnel' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="card-base p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                15-Min SLA Compliance
              </p>
              <p className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
                {velocityStats.slaCompliancePct}%
              </p>
            </div>
            <div className="card-base p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Median Speed-to-Lead
              </p>
              <p className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
                {velocityStats.avgSpeed > 0 ? `${velocityStats.avgSpeed} mins` : '—'}
              </p>
            </div>
            <div className="card-base p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Avg Days to Onboard
              </p>
              <p className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
                {velocityStats.avgCycleDays > 0 ? `${velocityStats.avgCycleDays} days` : '—'}
              </p>
            </div>
          </div>

          <div className="card-base p-5 space-y-4">
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <BarChart3 className="size-4 text-primary" />
              Stage-by-Stage Pipeline Distribution
            </h2>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={funnelRows} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="shortStage" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--popover)',
                      borderColor: 'var(--border)',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Leads" fill="#3b82f6" radius={[6, 6, 0, 0]}>
                    {funnelRows.map((entry) => (
                      <Cell
                        key={entry.stage}
                        fill={
                          entry.stage === 'Converted'
                            ? '#10b981'
                            : entry.stage === 'Lost'
                            ? '#64748b'
                            : '#3b82f6'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CHANNEL ROI & CAC */}
      {activeTab === 'channel_roi' && (
        <div className="space-y-5">
          <div className="card-base overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  Channel Ad Spend, CAC &amp; Revenue Attribution ({currentMonthKey})
                </h2>
                <p className="text-xs text-muted-foreground">
                  Edit monthly channel spend inline to recalculate Customer Acquisition Cost &amp; ROI multiple
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Channel</th>
                    <th className="px-4 py-3 text-right">Leads</th>
                    <th className="px-4 py-3 text-right">Qualified+</th>
                    <th className="px-4 py-3 text-right">Converted</th>
                    <th className="px-4 py-3 text-right">Monthly Spend (₹)</th>
                    <th className="px-4 py-3 text-right">CAC</th>
                    <th className="px-4 py-3 text-right">Converted Value</th>
                    <th className="px-4 py-3 text-right">ROI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {channelRoiRows.map((r) => (
                    <tr key={r.source} className="hover:bg-muted/25">
                      <td className="px-4 py-3 font-bold text-foreground">{r.source}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{r.leads}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{r.qualified}</td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {r.convertedCount}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            value={spendDrafts[r.source] ?? String(r.spend)}
                            onChange={(e) =>
                              setSpendDrafts((prev) => ({ ...prev, [r.source]: e.target.value }))
                            }
                            className="w-24 rounded border border-input bg-background px-2 py-1 text-right font-mono text-xs text-foreground"
                          />
                          {spendDrafts[r.source] !== undefined &&
                            Number(spendDrafts[r.source]) !== r.spend && (
                              <button
                                type="button"
                                onClick={() => void handleSaveSpend(r.source)}
                                className="rounded bg-primary px-2 py-1 text-[10px] font-semibold text-primary-foreground cursor-pointer"
                              >
                                Save
                              </button>
                            )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatINR(r.cac)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-foreground tabular-nums">
                        {formatINR(r.convValue)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {r.roiMultiple > 0 ? `${r.roiMultiple}x` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card-base p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground">Pipeline Value vs. Ad Spend by Channel</h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={channelRoiRows} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="source" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--popover)',
                      borderColor: 'var(--border)',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                    }}
                    formatter={(val: any) => formatINR(Number(val) || 0)}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="pipelineValue" name="Pipeline Est. Value" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="spend" name="Channel Ad Spend" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: WEIGHTED FORECAST */}
      {activeTab === 'forecast' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="card-base p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Unweighted Active + Converted Value
              </p>
              <p className="mt-1.5 text-3xl font-bold text-foreground tabular-nums">
                {formatLakhs(totalRawActiveAndConverted)}
              </p>
            </div>
            <div className="card-base p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Stage-Weighted Expected Opening Revenue
              </p>
              <p className="mt-1.5 text-3xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatLakhs(totalWeightedForecast)}
              </p>
            </div>
          </div>

          <div className="card-base overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Pipeline Stage</th>
                  <th className="px-4 py-3 text-right">Leads</th>
                  <th className="px-4 py-3 text-right">Win Probability</th>
                  <th className="px-4 py-3 text-right">Gross Value</th>
                  <th className="px-4 py-3 text-right">Weighted Forecast</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {forecastRows.map((r) => (
                  <tr key={r.stage} className="hover:bg-muted/25">
                    <td className="px-4 py-3 font-bold text-foreground">{r.stage}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.count}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{r.probPct}%</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(r.rawVal)}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatINR(r.weightedVal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: EXECUTIVE COACHING & LOST REASONS */}
      {activeTab === 'coaching' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="card-base overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-bold text-foreground">Inside-Sales Executive Coaching Scorecard</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Executive</th>
                    <th className="px-4 py-3 text-right">Leads</th>
                    <th className="px-4 py-3 text-right">Connect %</th>
                    <th className="px-4 py-3 text-right">SLA ≤15m</th>
                    <th className="px-4 py-3 text-right">Readiness</th>
                    <th className="px-4 py-3 text-right">Converted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {coachingRows.map((r) => (
                    <tr key={r.exec} className="hover:bg-muted/25">
                      <td className="px-4 py-3 font-bold text-foreground">{r.exec}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{r.assigned}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {r.connectRate}% ({r.connected}/{r.attempts})
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{r.slaPct}%</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{r.avgReadiness}</td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {r.convertedCount} ({formatLakhs(r.convertedVal)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card-base overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 flex items-center gap-2">
              <AlertCircle className="size-4 text-rose-500" />
              <h2 className="text-sm font-bold text-foreground">Lost Deal Root-Cause Breakdown</h2>
            </div>
            <div className="divide-y divide-border">
              {lostReasonRows.map((r) => (
                <div key={r.reason} className="px-5 py-3 flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">{r.reason}</span>
                  <div className="text-right tabular-nums">
                    <span className="font-bold text-foreground">{r.count} leads</span>
                    <span className="ml-2 font-mono text-muted-foreground">
                      ({formatINR(r.lostValue)})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default AcquisitionAnalyticsPage;
