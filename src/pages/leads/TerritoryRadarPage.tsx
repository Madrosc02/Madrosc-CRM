import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Flame,
  Lock,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { indianStates } from '../../data/indianStatesAndDistricts';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { formatINR } from '../../lib/currencyFormat';
import { computeMonopolySeatWarmers } from '../../lib/workingCapitalEngine';
import type { DistrictAvailabilityStatus, WhitespaceOpportunityTier } from '../../types';
import { TerritoryStatusPill } from '../../components/leads/TerritoryStatusPill';

const TIER_BADGE: Record<WhitespaceOpportunityTier, string> = {
  'High-Priority Expansion':
    'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200',
  'Active Demand':
    'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-200',
  Monitor:
    'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300',
  'Saturated / Locked':
    'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-200',
};

export const TerritoryRadarPage: React.FC = () => {
  const navigate = useNavigate();
  const { customers } = useApp();
  const { territoryWhitespaceList, leads } = useLeads();
  const [viewTab, setViewTab] = useState<'whitespace' | 'seat_warmers'>('whitespace');
  const pendingLocationLeadsCount = useMemo(
    () =>
      leads.filter(
        (l) => l.stage !== 'Converted' && l.stage !== 'Lost' && (!l.state || !l.district || l.locationConfirmed === false),
      ).length,
    [leads],
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedState, setSelectedState] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | DistrictAvailabilityStatus>('All');
  const [highOppVacantOnly, setHighOppVacantOnly] = useState(false);

  const seatWarmers = useMemo(
    () => computeMonopolySeatWarmers({ customers, leads }),
    [customers, leads],
  );

  const filteredSeatWarmers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return seatWarmers.filter((w) => {
      if (selectedState !== 'All' && w.state !== selectedState) return false;
      if (q) {
        const hay = `${w.firmName} ${w.district} ${w.state} ${w.assignedExecutive} ${w.topWaitingLeadNames.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [seatWarmers, selectedState, searchQuery]);

  const summary = useMemo(() => {
    let vacant = 0;
    let nonMonopoly = 0;
    let reserved = 0;
    let locked = 0;
    let highPriorityExpansion = 0;
    for (const d of territoryWhitespaceList) {
      if (d.availabilityStatus === 'Locked') locked++;
      else if (d.availabilityStatus === 'Monopoly Reserved') reserved++;
      else if (d.availabilityStatus === 'Non-Monopoly Open') nonMonopoly++;
      else vacant++;

      if (d.opportunityTier === 'High-Priority Expansion') highPriorityExpansion++;
    }
    return {
      total: territoryWhitespaceList.length,
      vacant,
      nonMonopoly,
      reserved,
      locked,
      highPriorityExpansion,
    };
  }, [territoryWhitespaceList]);

  const filteredDistricts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return territoryWhitespaceList.filter((d) => {
      if (selectedState !== 'All' && d.state !== selectedState) return false;
      if (statusFilter !== 'All' && d.availabilityStatus !== statusFilter) return false;
      if (
        highOppVacantOnly &&
        !(d.availabilityStatus === 'Vacant - Monopoly Available' && d.whitespaceScore >= 65)
      ) {
        return false;
      }
      if (q) {
        const hay = `${d.district} ${d.state} ${d.lockedByName || ''} ${d.opportunityTier}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [territoryWhitespaceList, selectedState, statusFilter, highOppVacantOnly, searchQuery]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Territory Whitespace War-Room
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Live monopoly availability, 30-day Meta/Portal inquiry heat &amp; Whitespace Opportunity Score across{' '}
            {summary.total} districts (<code>v_territory_whitespace</code>)
            {pendingLocationLeadsCount > 0 && (
              <span className="ml-2 inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                {pendingLocationLeadsCount} lead{pendingLocationLeadsCount === 1 ? '' : 's'} awaiting district confirmation
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewTab('whitespace')}
              className={`rounded-md px-3 py-1.5 cursor-pointer transition-colors ${
                viewTab === 'whitespace'
                  ? 'bg-card text-foreground shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              District Whitespace ({summary.total})
            </button>
            <button
              type="button"
              onClick={() => setViewTab('seat_warmers')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 cursor-pointer transition-colors ${
                viewTab === 'seat_warmers'
                  ? 'bg-rose-600 text-white shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <AlertTriangle className="size-3" />
              Monopoly Seat-Warmers ({seatWarmers.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setViewTab('whitespace');
              setHighOppVacantOnly((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              highOppVacantOnly
                ? 'border-emerald-500 bg-emerald-600 text-white shadow-xs'
                : 'border-emerald-400/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20'
            }`}
          >
            <Flame className="size-3.5" />
            High-Opportunity Vacant ({summary.highPriorityExpansion})
          </button>
        </div>
      </div>

      {/* 5 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setHighOppVacantOnly((v) => !v);
            setStatusFilter('All');
          }}
          className={`card-base p-4 text-left cursor-pointer ${
            highOppVacantOnly ? 'ring-2 ring-emerald-500' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <span>High-Priority Whitespace</span>
            <Sparkles className="size-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">
            {summary.highPriorityExpansion}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setHighOppVacantOnly(false);
            setStatusFilter(
              statusFilter === 'Vacant - Monopoly Available' ? 'All' : 'Vacant - Monopoly Available',
            );
          }}
          className={`card-base p-4 text-left cursor-pointer ${
            statusFilter === 'Vacant - Monopoly Available' ? 'ring-2 ring-emerald-500' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <span>Vacant · Monopoly Open</span>
            <ShieldCheck className="size-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">{summary.vacant}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setHighOppVacantOnly(false);
            setStatusFilter(statusFilter === 'Non-Monopoly Open' ? 'All' : 'Non-Monopoly Open');
          }}
          className={`card-base p-4 text-left cursor-pointer ${
            statusFilter === 'Non-Monopoly Open' ? 'ring-2 ring-teal-500' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-teal-700 dark:text-teal-400">
            <span>Non-Monopoly Open</span>
            <Users className="size-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">{summary.nonMonopoly}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setHighOppVacantOnly(false);
            setStatusFilter(statusFilter === 'Monopoly Reserved' ? 'All' : 'Monopoly Reserved');
          }}
          className={`card-base p-4 text-left cursor-pointer ${
            statusFilter === 'Monopoly Reserved' ? 'ring-2 ring-amber-500' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-amber-700 dark:text-amber-400">
            <span>Monopoly Reserved (72h)</span>
            <Clock className="size-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">{summary.reserved}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setHighOppVacantOnly(false);
            setStatusFilter(statusFilter === 'Locked' ? 'All' : 'Locked');
          }}
          className={`card-base p-4 text-left cursor-pointer ${
            statusFilter === 'Locked' ? 'ring-2 ring-rose-500' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-rose-700 dark:text-rose-400">
            <span>Locked (Active Client)</span>
            <Lock className="size-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">{summary.locked}</p>
        </button>
      </div>

      {/* Filters */}
      <div className="card-base p-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search any Indian district, state, expansion tier, or lock holder..."
            className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm text-foreground"
          />
        </div>

        <select
          value={selectedState}
          onChange={(e) => setSelectedState(e.target.value)}
          className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
        >
          <option value="All">All 36 States &amp; UTs</option>
          {indianStates.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'All' | DistrictAvailabilityStatus)}
          className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
        >
          <option value="All">All Availability</option>
          <option value="Vacant - Monopoly Available">Vacant - Monopoly Available</option>
          <option value="Non-Monopoly Open">Non-Monopoly Open</option>
          <option value="Monopoly Reserved">Monopoly Reserved</option>
          <option value="Locked">Locked</option>
        </select>
      </div>

      {/* Main Table: District Whitespace OR Monopoly Seat-Warmer Audit */}
      {viewTab === 'seat_warmers' ? (
        <div className="card-base overflow-hidden">
          <div className="border-b border-border bg-rose-50/50 dark:bg-rose-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-foreground">
                Monopoly Seat-Warmer &amp; Opportunity Cost Audit ({filteredSeatWarmers.length})
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Exclusive monopoly partners billing below 55% district benchmark paired with open acquisition leads waiting in that exact district.
              </p>
            </div>
          </div>
          {filteredSeatWarmers.length === 0 ? (
            <div className="p-10 text-center text-xs text-muted-foreground">
              No underperforming monopoly territories found in this filter.
            </div>
          ) : (
            <div className="max-h-[580px] overflow-y-auto overflow-x-auto custom-scrollbar">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-border bg-muted/85 backdrop-blur text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Monopoly Partner &amp; Territory</th>
                    <th className="px-4 py-3">Exec</th>
                    <th className="px-4 py-3 text-right">3M Avg Billing</th>
                    <th className="px-4 py-3 text-right">District Benchmark</th>
                    <th className="px-4 py-3">Yield %</th>
                    <th className="px-4 py-3">Waiting Leads in District</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredSeatWarmers.map((w) => (
                    <tr key={w.customerId} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-foreground">{w.firmName}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {w.district}, {w.state}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">{w.assignedExecutive}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-foreground">
                        {formatINR(w.avg3mBilling)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-muted-foreground tabular-nums">
                        {formatINR(w.districtBenchmark)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                            w.severity === 'Critical'
                              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                              : w.severity === 'Watch'
                                ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                                : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                          }`}
                        >
                          {w.yieldPct}% · {w.severity}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {w.waitingLeadsCount > 0 ? (
                          <div>
                            <span className="font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                              {w.waitingLeadsCount} waiting lead{w.waitingLeadsCount > 1 ? 's' : ''}
                            </span>
                            <p className="text-[10.5px] text-muted-foreground truncate max-w-[220px]">
                              {w.topWaitingLeadNames.join(', ')}
                            </p>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">0 active inquiries</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate(`/ledger/${w.customerId}`)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                          >
                            Ledger <ArrowUpRight className="size-3" />
                          </button>
                          {w.waitingLeadsCount > 0 && (
                            <button
                              type="button"
                              onClick={() => navigate(`/leads/pipeline`)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0F6B54] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0D5B47] cursor-pointer"
                            >
                              Pipeline <ArrowUpRight className="size-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
      <div className="card-base overflow-hidden">
        <div className="max-h-[580px] overflow-y-auto overflow-x-auto custom-scrollbar">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/85 backdrop-blur text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">District &amp; State</th>
                <th className="px-4 py-3">Whitespace Score</th>
                <th className="px-4 py-3">Opportunity Tier</th>
                <th className="px-4 py-3 text-right">30d Inquiries</th>
                <th className="px-4 py-3">Availability Status</th>
                <th className="px-4 py-3">Lock / Ad Focus Insight</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredDistricts.slice(0, 250).map((cell) => (
                <tr key={`${cell.state}::${cell.district}`} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-foreground flex items-center gap-1.5">
                      <MapPin className="size-3.5 text-muted-foreground shrink-0" />
                      {cell.district}
                    </div>
                    <p className="text-[11px] text-muted-foreground pl-5">
                      {cell.state}
                      {cell.isUt ? ' (UT)' : ''}
                    </p>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-20 h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            cell.whitespaceScore >= 65
                              ? 'bg-emerald-500'
                              : cell.whitespaceScore >= 40
                              ? 'bg-sky-500'
                              : 'bg-slate-400'
                          }`}
                          style={{ width: `${cell.whitespaceScore}%` }}
                        />
                      </div>
                      <span className="font-mono font-bold text-foreground tabular-nums">
                        {cell.whitespaceScore}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        TIER_BADGE[cell.opportunityTier]
                      }`}
                    >
                      <TrendingUp className="size-2.5" />
                      {cell.opportunityTier}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <span className="font-mono font-bold text-foreground tabular-nums">
                      {cell.inquiryCount30d}
                    </span>
                    {cell.pipelineValue30d > 0 && (
                      <p className="text-[10px] font-mono text-muted-foreground">
                        {formatINR(cell.pipelineValue30d)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <TerritoryStatusPill availability={cell} />
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {cell.availabilityStatus === 'Locked' ? (
                      <span>
                        Active Monopoly Partner:{' '}
                        <strong className="text-foreground">{cell.lockedByName}</strong>
                      </span>
                    ) : cell.availabilityStatus === 'Monopoly Reserved' ? (
                      <span>
                        Soft-Lock: <strong className="text-foreground">{cell.lockedByName}</strong> (
                        {cell.assignedTo})
                      </span>
                    ) : cell.opportunityTier === 'High-Priority Expansion' ? (
                      <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                        Prime Meta Ads target · {cell.statePartnerCount} active partners in state
                      </span>
                    ) : cell.availabilityStatus === 'Non-Monopoly Open' ? (
                      <span>{cell.nonMonopolyCount} Non-Monopoly partner(s) · Open</span>
                    ) : (
                      <span>Open for Monopoly or Non-Monopoly</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredDistricts.length > 250 && (
          <div className="border-t border-border bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
            Showing top 250 of {filteredDistricts.length} matching districts sorted by Whitespace Opportunity Score.
          </div>
        )}
      </div>
      )}
    </div>
  );
};

export default TerritoryRadarPage;
