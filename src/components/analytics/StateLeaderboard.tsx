import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Phone, Trophy, Users, MapPin, UserCheck, ArrowRight, Inbox } from 'lucide-react';
import { Customer } from '../../types';
import { useApp } from '../../contexts/AppContext';
import {
  computeExecutiveLeaderboard,
  computeStateDivisionMatrix,
} from '../../lib/analyticsHubEngine';
import { resolveMasterStateName } from '../../data/indianStatesAndDistricts';
import { friendlyExecName, smartCleanFirmName } from '../../lib/executiveDeskEngine';
import { formatCleanLocation } from '../../lib/analyticsV2Helpers';
import { formatINR } from '../../lib/currencyFormat';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';
import RankingsDrawer, {
  type ClientRankingRow,
  type LeaderboardTab,
  type StateRankingRow,
  type TeamRankingRow,
} from './RankingsDrawer';

interface StateLeaderboardProps {
  customers: Customer[];
}

const StateLeaderboard: React.FC<StateLeaderboardProps> = ({ customers }) => {
  const navigate = useNavigate();
  const drilldown = useAnalyticsDrilldown();
  const { invoices, allPayments, products, sales, remarks, quotes, userSettings } = useApp();
  const [activeTab, setActiveTab] = useState<LeaderboardTab>('states');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const monthlyTarget = userSettings?.monthlyRevenueTarget || 4000000;

  const stateRows: StateRankingRow[] = useMemo(() => {
    const result = computeStateDivisionMatrix({
      customers,
      invoices,
      payments: allPayments,
      products,
      monthlyTarget,
    });
    const maxRev = result.states.length > 0 && result.states[0].revenue > 0 ? result.states[0].revenue : 1;
    return result.states.map((d) => ({
      state: d.state,
      revenue: d.revenue,
      customers: d.customersCount,
      activeCount: d.activeCount,
      growth: d.growthPct,
      percentOfMax: Math.min(100, (d.revenue / maxRev) * 100),
      customerList: d.customers,
    }));
  }, [customers, invoices, allPayments, products, monthlyTarget]);

  const clientRows: ClientRankingRow[] = useMemo(() => {
    const sorted = [...customers].sort(
      (a, b) => (b.salesThisMonth || 0) - (a.salesThisMonth || 0) || (b.avg6MoSales || 0) - (a.avg6MoSales || 0),
    );
    const maxRev = sorted.length > 0 && (sorted[0].salesThisMonth || 0) > 0 ? sorted[0].salesThisMonth : 1;
    return sorted.map((c) => {
      const stateLabel = resolveMasterStateName(c.state, c.district) || c.state || 'Unknown State';
      return {
        customer: c,
        firmName: smartCleanFirmName(c.firmName || c.name || 'Unnamed Partner'),
        locationLabel: formatCleanLocation(c.district, stateLabel),
        revenue: c.salesThisMonth || 0,
        outstanding: c.outstandingBalance || 0,
        percentOfMax: Math.min(100, ((c.salesThisMonth || 0) / maxRev) * 100),
      };
    });
  }, [customers]);

  const teamRows: TeamRankingRow[] = useMemo(() => {
    const execs = computeExecutiveLeaderboard({
      customers,
      sales,
      invoices,
      remarks,
      quotes,
      monthlyTarget,
    });
    const maxRev = execs.length > 0 && execs[0].revenue > 0 ? execs[0].revenue : 1;
    return execs.map((ex) => {
      const states = Array.from(
        new Set(
          ex.assignedCustomers
            .map((c) => resolveMasterStateName(c.state) || c.state)
            .filter(Boolean),
        ),
      );
      const assignedStatesLabel = states.length > 0 ? states.slice(0, 3).join(', ') + (states.length > 3 ? ` +${states.length - 3}` : '') : ex.territoryDesk;
      return {
        executive: ex,
        assignedStatesLabel,
        percentOfMax: Math.min(100, (ex.revenue / maxRev) * 100),
      };
    });
  }, [customers, sales, invoices, remarks, quotes, monthlyTarget]);

  const visibleStates = stateRows.slice(0, 5);
  const visibleClients = clientRows.slice(0, 5);
  const visibleTeam = teamRows.slice(0, 5);

  const activeTotalCount =
    activeTab === 'states' ? stateRows.length : activeTab === 'clients' ? clientRows.length : teamRows.length;

  const rankBadgeClass = (index: number) => {
    if (index === 0) return 'bg-gradient-to-br from-amber-200 to-amber-400 text-amber-900 border-amber-300';
    if (index === 1) return 'bg-gradient-to-br from-slate-200 to-slate-400 text-slate-800 border-slate-300';
    if (index === 2) return 'bg-gradient-to-br from-orange-200 to-orange-400 text-orange-900 border-orange-300';
    return 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  };

  return (
    <>
      <div className="card-base bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 flex flex-col h-[560px] shadow-sm relative overflow-hidden group">
        {/* Card Header with 3-Tab Switcher */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-3.5 shrink-0 z-10">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100">
                Performance Rankings
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {activeTab === 'states' && 'Regional revenue leaders (reconciled with Division Matrix)'}
                {activeTab === 'clients' && 'Top billing franchise partners with direct Call Mode launch'}
                {activeTab === 'team' && 'Chandigarh inside-sales executives & quota attainment'}
              </p>
            </div>
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <Trophy className="w-4 h-4" />
            </div>
          </div>

          <div className="inline-flex w-full bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
            {(
              [
                { id: 'states', label: 'States' },
                { id: 'clients', label: 'Clients' },
                { id: 'team', label: 'Sales Team' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 py-1.5 px-3 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Zero-Overlap Rows */}
        <div className="flex-1 p-4 flex flex-col gap-2.5 overflow-y-auto z-10">
          {activeTab === 'states' &&
            visibleStates.map((data, index) => (
              <div
                key={data.state}
                onClick={() =>
                  drilldown?.openDrilldown({
                    kind: 'state',
                    stateName: data.state,
                    customers: data.customerList,
                  })
                }
                className="relative min-h-[56px] shrink-0 px-3.5 py-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800/90 hover:border-indigo-200 dark:hover:border-indigo-800 hover:shadow-sm bg-white dark:bg-[#141e33] transition-all cursor-pointer overflow-hidden flex items-center justify-between gap-3"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-indigo-50/75 dark:bg-indigo-950/30 pointer-events-none border-r border-indigo-100/80 dark:border-indigo-900/40"
                  style={{ width: `${data.percentOfMax}%` }}
                />
                <div className="relative z-10 flex items-center gap-3 min-w-0">
                  <div className={`w-9 h-9 shrink-0 flex items-center justify-center rounded-lg font-extrabold text-xs border shadow-xs ${rankBadgeClass(index)}`}>
                    #{index + 1}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                      {data.state}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {data.customers} Partners · {data.activeCount} Active
                    </p>
                  </div>
                </div>
                <div className="relative z-10 text-right shrink-0">
                  <div className="font-mono font-bold text-sm text-slate-800 dark:text-slate-100 tabular-nums">
                    {formatINR(data.revenue)}
                  </div>
                  <span
                    className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full mt-0.5 tabular-nums ${
                      data.growth >= 0
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    {data.growth >= 0 ? '↑' : '↓'} {Math.abs(data.growth).toFixed(1)}%
                  </span>
                </div>
              </div>
            ))}

          {activeTab === 'clients' &&
            visibleClients.map((data, index) => (
              <div
                key={data.customer.id}
                onClick={() =>
                  drilldown?.openDrilldown({
                    kind: 'partner',
                    customer: data.customer,
                  })
                }
                className="relative min-h-[56px] shrink-0 px-3.5 py-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800/90 hover:border-indigo-200 dark:hover:border-indigo-800 hover:shadow-sm bg-white dark:bg-[#141e33] transition-all cursor-pointer overflow-hidden flex items-center justify-between gap-3"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-emerald-50/60 dark:bg-emerald-950/25 pointer-events-none border-r border-emerald-100/80 dark:border-emerald-900/40"
                  style={{ width: `${data.percentOfMax}%` }}
                />
                <div className="relative z-10 flex items-center gap-3 min-w-0">
                  <div className={`w-9 h-9 shrink-0 flex items-center justify-center rounded-lg font-extrabold text-xs border shadow-xs ${rankBadgeClass(index)}`}>
                    #{index + 1}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                      {data.firmName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 mt-0.5">
                      <Users className="w-3 h-3 shrink-0" />
                      {data.locationLabel}
                    </p>
                  </div>
                </div>
                <div className="relative z-10 flex items-center gap-2.5 shrink-0">
                  <div className="text-right">
                    <div className="font-mono font-bold text-sm text-slate-800 dark:text-slate-100 tabular-nums">
                      {formatINR(data.revenue)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/call-mode?customerId=${data.customer.id}`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
                    title="Call Partner in Call Mode"
                  >
                    <Phone className="w-3 h-3" />
                    Call
                  </button>
                </div>
              </div>
            ))}

          {activeTab === 'team' &&
            visibleTeam.map((data, index) => (
              <div
                key={data.executive.name}
                onClick={() =>
                  drilldown?.openDrilldown({
                    kind: 'executive',
                    executive: data.executive,
                  })
                }
                className="relative min-h-[56px] shrink-0 px-3.5 py-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800/90 hover:border-indigo-200 dark:hover:border-indigo-800 hover:shadow-sm bg-white dark:bg-[#141e33] transition-all cursor-pointer overflow-hidden flex items-center justify-between gap-3"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-indigo-50/65 dark:bg-indigo-950/30 pointer-events-none border-r border-indigo-100/80 dark:border-indigo-900/40"
                  style={{ width: `${data.percentOfMax}%` }}
                />
                <div className="relative z-10 flex items-center gap-3 min-w-0">
                  <div className={`w-9 h-9 shrink-0 flex items-center justify-center rounded-lg font-extrabold text-xs border shadow-xs ${rankBadgeClass(index)}`}>
                    #{index + 1}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                      {friendlyExecName(data.executive.name)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 mt-0.5">
                      <UserCheck className="w-3 h-3 shrink-0" />
                      {data.assignedStatesLabel}
                    </p>
                  </div>
                </div>
                <div className="relative z-10 text-right shrink-0">
                  <div className="font-mono font-bold text-sm text-slate-800 dark:text-slate-100 tabular-nums">
                    {formatINR(data.executive.revenue)}
                  </div>
                  <span
                    className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full mt-0.5 tabular-nums ${
                      data.executive.quotaPct >= 80
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : data.executive.quotaPct >= 50
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {data.executive.quotaPct.toFixed(1)}% quota
                  </span>
                </div>
              </div>
            ))}

          {activeTotalCount === 0 && (
            <div className="text-center py-12 flex flex-col items-center justify-center text-slate-400">
              <Inbox className="size-8 mb-3 opacity-50" />
              <span className="text-sm font-medium">No ranking data available for current filter</span>
            </div>
          )}
        </div>

        {/* Footer opens spacious Slide-Over Ranking Drawer */}
        {activeTotalCount > 0 && (
          <div className="p-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 shrink-0 z-10 text-center">
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 transition-colors inline-flex items-center justify-center gap-1.5 w-full py-1 cursor-pointer"
            >
              View Complete Rankings ({activeTotalCount}) <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <RankingsDrawer
        open={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        stateRows={stateRows}
        clientRows={clientRows}
        teamRows={teamRows}
      />
    </>
  );
};

export default StateLeaderboard;
