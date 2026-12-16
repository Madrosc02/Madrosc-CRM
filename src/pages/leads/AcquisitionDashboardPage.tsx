import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import {
  getMonopolyHoldStatus,
  getSpeedToLeadMinutes,
  LEAD_EXECUTIVES,
  LEAD_SOURCES,
} from '../../lib/leadsEngine';
import FadeIn from '../../components/ui/FadeIn';

export const AcquisitionDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { leads } = useLeads();

  const metrics = useMemo(() => {
    const activeLeads = leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost');
    const convertedLeads = leads.filter((l) => l.stage === 'Converted');
    const todayIso = new Date().toISOString().slice(0, 10);
    const newTodayCount = leads.filter((l) => l.createdAt.slice(0, 10) === todayIso).length;
    const activePipelineVal = activeLeads.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);

    const speedList = leads
      .map((l) => getSpeedToLeadMinutes(l))
      .filter((m): m is number => m !== null);
    const avgSpeedMins =
      speedList.length > 0 ? Math.round(speedList.reduce((a, b) => a + b, 0) / speedList.length) : 0;

    const monopolyHolds = leads.filter((l) => {
      const hold = getMonopolyHoldStatus(l);
      return hold.isActiveHold;
    });
    const expiringSoonHolds = monopolyHolds.filter((l) => getMonopolyHoldStatus(l).isExpiringSoon);

    const convRate = leads.length > 0 ? Math.round((convertedLeads.length / leads.length) * 1000) / 10 : 0;
    const convertedVal = convertedLeads.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);

    const sourceRows = LEAD_SOURCES.map((source) => {
      const list = leads.filter((l) => l.source === source);
      const qualified = list.filter((l) => l.stage !== 'New' && l.stage !== 'Lost').length;
      const converted = list.filter((l) => l.stage === 'Converted');
      const estVal = list.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
      const rate = list.length > 0 ? Math.round((converted.length / list.length) * 100) : 0;
      return {
        source,
        total: list.length,
        qualified,
        convertedCount: converted.length,
        convPct: rate,
        estValue: estVal,
      };
    }).sort((a, b) => b.convertedCount - a.convertedCount || b.total - a.total);

    const topSource = sourceRows[0]?.total ? sourceRows[0].source : 'Meta Ads';

    const execLeaderboard = LEAD_EXECUTIVES.map((exec) => {
      const mine = leads.filter((l) => l.assignedTo === exec);
      const contacted = mine.filter((l) => Boolean(l.firstContactedAt)).length;
      const holds = mine.filter((l) => getMonopolyHoldStatus(l).isActiveHold).length;
      const converted = mine.filter((l) => l.stage === 'Converted' || l.convertedBy === exec).length;
      const execSpeeds = mine
        .map((l) => getSpeedToLeadMinutes(l))
        .filter((m): m is number => m !== null);
      const avgSla =
        execSpeeds.length > 0
          ? Math.round(execSpeeds.reduce((a, b) => a + b, 0) / execSpeeds.length)
          : null;
      return {
        exec,
        assigned: mine.length,
        contacted,
        holds,
        converted,
        avgSla,
      };
    });

    return {
      activeCount: activeLeads.length,
      newTodayCount,
      activePipelineVal,
      avgSpeedMins,
      monopolyHolds,
      expiringSoonCount: expiringSoonHolds.length,
      convertedCount: convertedLeads.length,
      convRate,
      convertedVal,
      topSource,
      sourceRows,
      execLeaderboard,
    };
  }, [leads]);

  const speedTone =
    metrics.avgSpeedMins === 0
      ? 'text-muted-foreground'
      : metrics.avgSpeedMins <= 15
      ? 'text-emerald-600 dark:text-emerald-400'
      : metrics.avgSpeedMins <= 45
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-rose-600 dark:text-rose-400';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Acquisition Command</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Pre-conversion PCD franchise pipeline, Speed-to-Lead SLA, Monopoly soft-locks &amp; Source ROI
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/leads/pipeline')}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer self-start"
        >
          Open Leads &amp; Follow-Up Hub
          <ArrowRight className="size-4" />
        </button>
      </div>

      {/* Executive KPI Strip */}
      <FadeIn>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="card-base relative overflow-hidden p-5">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-primary" />
            <div className="flex items-start justify-between mb-3">
              <span className="size-9 rounded-lg flex items-center justify-center bg-info-soft text-primary">
                <Target className="size-4" />
              </span>
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-300 tabular-nums">
                +{metrics.newTodayCount} New Today
              </span>
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-1">
              Active Pipeline Leads
            </p>
            <h3 className="text-[26px] font-bold text-foreground leading-none tabular-nums">
              {metrics.activeCount}
            </h3>
            <p className="text-xs text-muted-foreground mt-2 tabular-nums">
              {formatLakhs(metrics.activePipelineVal)} est. opening orders
            </p>
          </div>

          <div className="card-base relative overflow-hidden p-5">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-amber-500" />
            <div className="flex items-start justify-between mb-3">
              <span className="size-9 rounded-lg flex items-center justify-center bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Clock className="size-4" />
              </span>
              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                Target ≤ 15m
              </span>
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-1">
              Avg Speed-to-Lead
            </p>
            <h3 className={`text-[26px] font-bold leading-none tabular-nums ${speedTone}`}>
              {metrics.avgSpeedMins > 0 ? `${metrics.avgSpeedMins} min` : '—'}
            </h3>
            <p className="text-xs text-muted-foreground mt-2">
              Creation to first outbound contact
            </p>
          </div>

          <div className="card-base relative overflow-hidden p-5">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-purple-600" />
            <div className="flex items-start justify-between mb-3">
              <span className="size-9 rounded-lg flex items-center justify-center bg-purple-500/15 text-purple-600 dark:text-purple-400">
                <Sparkles className="size-4" />
              </span>
              {metrics.expiringSoonCount > 0 && (
                <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 tabular-nums">
                  {metrics.expiringSoonCount} expiring &lt;12h
                </span>
              )}
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-1">
              Active Monopoly Soft-Locks
            </p>
            <h3 className="text-[26px] font-bold text-foreground leading-none tabular-nums">
              {metrics.monopolyHolds.length}
            </h3>
            <p className="text-xs text-muted-foreground mt-2">
              72-hour district reservations held
            </p>
          </div>

          <div className="card-base relative overflow-hidden p-5">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600" />
            <div className="flex items-start justify-between mb-3">
              <span className="size-9 rounded-lg flex items-center justify-center bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="size-4" />
              </span>
              <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 tabular-nums">
                {metrics.convRate}% Conv
              </span>
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-1">
              Converted &amp; Source ROI
            </p>
            <h3 className="text-[26px] font-bold text-foreground leading-none tabular-nums">
              {metrics.convertedCount} Partners
            </h3>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-2 tabular-nums">
              Top: {metrics.topSource} · {formatLakhs(metrics.convertedVal)}
            </p>
          </div>
        </div>
      </FadeIn>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Source ROI Table */}
        <section className="card-base lg:col-span-2 overflow-hidden">
          <div className="border-b border-border px-5 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="size-4 text-primary" />
              <h2 className="text-sm font-bold text-foreground">Acquisition Source ROI Attribution</h2>
            </div>
            <span className="text-xs text-muted-foreground">{leads.length} total leads</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Source Channel</th>
                  <th className="px-4 py-2.5 text-right">Leads</th>
                  <th className="px-4 py-2.5 text-right">Qualified+</th>
                  <th className="px-4 py-2.5 text-right">Converted</th>
                  <th className="px-4 py-2.5 text-right">Conv %</th>
                  <th className="px-4 py-2.5 text-right">Est. Order Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {metrics.sourceRows.map((row) => (
                  <tr key={row.source} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5 font-semibold text-foreground">{row.source}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{row.total}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{row.qualified}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {row.convertedCount}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{row.convPct}%</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {formatINR(row.estValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Acquisition Executive Leaderboard */}
        <section className="card-base overflow-hidden">
          <div className="border-b border-border px-5 py-3.5 flex items-center gap-2">
            <Users className="size-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-sm font-bold text-foreground">Acquisition Executive Leaderboard</h2>
          </div>
          <div className="divide-y divide-border">
            {metrics.execLeaderboard.map((row) => (
              <div key={row.exec} className="px-5 py-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-foreground">{row.exec}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.assigned} assigned · {row.contacted} contacted · {row.holds} soft-locks
                  </p>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {row.converted} Converted
                  </span>
                  <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                    Avg SLA: {row.avgSla !== null ? `${row.avgSla}m` : '—'}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {metrics.monopolyHolds.length > 0 && (
            <div className="border-t border-border bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                Active 72h Monopoly Holds
              </p>
              {metrics.monopolyHolds.map((l) => {
                const hold = getMonopolyHoldStatus(l);
                return (
                  <div key={l.id} className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground truncate">
                      {l.district}, {l.state} ({l.firmName})
                    </span>
                    <span className="shrink-0 font-semibold text-amber-700 dark:text-amber-300">
                      {hold.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
export default AcquisitionDashboardPage;
