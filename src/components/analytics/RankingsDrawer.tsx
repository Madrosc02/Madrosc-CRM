import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Phone, Search, Trophy, Users, MapPin, UserCheck } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { formatINR } from '../../lib/currencyFormat';
import type { ExecutiveLeaderboardRow } from '../../lib/analyticsHubEngine';
import type { Customer } from '../../types';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';

export type LeaderboardTab = 'states' | 'clients' | 'team';

export interface StateRankingRow {
  state: string;
  revenue: number;
  customers: number;
  activeCount: number;
  growth: number;
  percentOfMax: number;
  customerList: Customer[];
}

export interface ClientRankingRow {
  customer: Customer;
  firmName: string;
  locationLabel: string;
  revenue: number;
  outstanding: number;
  percentOfMax: number;
}

export interface TeamRankingRow {
  executive: ExecutiveLeaderboardRow;
  assignedStatesLabel: string;
  percentOfMax: number;
}

interface RankingsDrawerProps {
  open: boolean;
  onClose: () => void;
  activeTab: LeaderboardTab;
  onTabChange: (tab: LeaderboardTab) => void;
  stateRows: StateRankingRow[];
  clientRows: ClientRankingRow[];
  teamRows: TeamRankingRow[];
}

const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;

const RankingsDrawer: React.FC<RankingsDrawerProps> = ({
  open,
  onClose,
  activeTab,
  onTabChange,
  stateRows,
  clientRows,
  teamRows,
}) => {
  const navigate = useNavigate();
  const drilldown = useAnalyticsDrilldown();
  const [query, setQuery] = useState('');

  const normalizedQuery = query.trim().toLowerCase();

  const filteredStates = useMemo(() => {
    if (!normalizedQuery) return stateRows;
    return stateRows.filter((r) => r.state.toLowerCase().includes(normalizedQuery));
  }, [stateRows, normalizedQuery]);

  const filteredClients = useMemo(() => {
    if (!normalizedQuery) return clientRows;
    return clientRows.filter(
      (r) =>
        r.firmName.toLowerCase().includes(normalizedQuery) ||
        r.locationLabel.toLowerCase().includes(normalizedQuery),
    );
  }, [clientRows, normalizedQuery]);

  const filteredTeam = useMemo(() => {
    if (!normalizedQuery) return teamRows;
    return teamRows.filter(
      (r) =>
        r.executive.name.toLowerCase().includes(normalizedQuery) ||
        r.assignedStatesLabel.toLowerCase().includes(normalizedQuery),
    );
  }, [teamRows, normalizedQuery]);

  const handleExportCsv = () => {
    let headers: string[] = [];
    let rows: (string | number)[][] = [];
    let filename = 'rankings';

    if (activeTab === 'states') {
      filename = 'state_rankings';
      headers = ['Rank', 'State / UT', 'Total Partners', 'Active Partners', 'MTD Revenue (INR)', 'Growth %'];
      rows = filteredStates.map((r, idx) => [
        idx + 1,
        escapeCsv(r.state),
        r.customers,
        r.activeCount,
        Math.round(r.revenue),
        r.growth.toFixed(1),
      ]);
    } else if (activeTab === 'clients') {
      filename = 'client_rankings';
      headers = ['Rank', 'Franchise Partner', 'District & State', 'MTD Revenue (INR)', 'Outstanding (INR)'];
      rows = filteredClients.map((r, idx) => [
        idx + 1,
        escapeCsv(r.firmName),
        escapeCsv(r.locationLabel),
        Math.round(r.revenue),
        Math.round(r.outstanding),
      ]);
    } else {
      filename = 'sales_team_rankings';
      headers = ['Rank', 'Executive', 'Assigned States', 'Quota %', 'MTD Revenue (INR)'];
      rows = filteredTeam.map((r, idx) => [
        idx + 1,
        escapeCsv(r.executive.name),
        escapeCsv(r.assignedStatesLabel),
        r.executive.quotaPct.toFixed(1),
        Math.round(r.executive.revenue),
      ]);
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${filename}_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[680px] p-0 flex flex-col bg-white dark:bg-[#0e1525] border-l border-slate-200 dark:border-slate-800"
      >
        <SheetHeader className="px-6 pt-6 pb-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-3 pr-8">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Trophy className="w-4 h-4" />
              </div>
              <div>
                <SheetTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Complete Commercial Rankings
                </SheetTitle>
                <SheetDescription className="text-xs text-slate-500 dark:text-slate-400">
                  Reconciled rankings across States/UTs, Franchise Partners &amp; Chandigarh Inside Sales
                </SheetDescription>
              </div>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
              {(
                [
                  { id: 'states', label: 'States', count: stateRows.length },
                  { id: 'clients', label: 'Clients', count: clientRows.length },
                  { id: 'team', label: 'Sales Team', count: teamRows.length },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  activeTab === 'states'
                    ? 'Search state or UT...'
                    : activeTab === 'clients'
                    ? 'Search firm or district...'
                    : 'Search executive or state...'
                }
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2.5">
          {activeTab === 'states' &&
            filteredStates.map((row, idx) => (
              <div
                key={row.state}
                onClick={() => {
                  onClose();
                  drilldown?.openDrilldown({
                    kind: 'state',
                    stateName: row.state,
                    customers: row.customerList,
                  });
                }}
                className="relative min-h-[56px] shrink-0 px-4 py-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141e33] hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer flex items-center justify-between gap-3 overflow-hidden"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-indigo-50/70 dark:bg-indigo-950/30 pointer-events-none"
                  style={{ width: `${row.percentOfMax}%` }}
                />
                <div className="relative z-10 flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {row.state}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {row.activeCount} Active / {row.customers} Total Partners
                    </p>
                  </div>
                </div>
                <div className="relative z-10 text-right shrink-0">
                  <p className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatINR(row.revenue)}
                  </p>
                  <span
                    className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      row.growth >= 0
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    {row.growth >= 0 ? '+' : ''}
                    {row.growth.toFixed(1)}%
                  </span>
                </div>
              </div>
            ))}

          {activeTab === 'clients' &&
            filteredClients.map((row, idx) => (
              <div
                key={row.customer.id}
                onClick={() => {
                  onClose();
                  drilldown?.openDrilldown({
                    kind: 'partner',
                    customer: row.customer,
                  });
                }}
                className="relative min-h-[56px] shrink-0 px-4 py-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141e33] hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer flex items-center justify-between gap-3 overflow-hidden"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-emerald-50/50 dark:bg-emerald-950/20 pointer-events-none"
                  style={{ width: `${row.percentOfMax}%` }}
                />
                <div className="relative z-10 flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {row.firmName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                      <Users className="w-3 h-3 shrink-0" />
                      {row.locationLabel}
                    </p>
                  </div>
                </div>
                <div className="relative z-10 flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <p className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatINR(row.revenue)}
                    </p>
                    {row.outstanding > 0 && (
                      <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                        O/S: {formatINR(row.outstanding)}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose();
                      navigate(`/call-mode?customerId=${row.customer.id}`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
                    title="Open Partner in Call Mode"
                  >
                    <Phone className="w-3 h-3" />
                    Call
                  </button>
                </div>
              </div>
            ))}

          {activeTab === 'team' &&
            filteredTeam.map((row, idx) => (
              <div
                key={row.executive.name}
                onClick={() => {
                  onClose();
                  drilldown?.openDrilldown({
                    kind: 'executive',
                    executive: row.executive,
                  });
                }}
                className="relative min-h-[56px] shrink-0 px-4 py-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141e33] hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer flex items-center justify-between gap-3 overflow-hidden"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-indigo-50/60 dark:bg-indigo-950/25 pointer-events-none"
                  style={{ width: `${row.percentOfMax}%` }}
                />
                <div className="relative z-10 flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {row.executive.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                      <UserCheck className="w-3 h-3 shrink-0" />
                      {row.assignedStatesLabel}
                    </p>
                  </div>
                </div>
                <div className="relative z-10 text-right shrink-0">
                  <p className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatINR(row.executive.revenue)}
                  </p>
                  <span
                    className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                      row.executive.quotaPct >= 80
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : row.executive.quotaPct >= 50
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {row.executive.quotaPct.toFixed(1)}% of quota
                  </span>
                </div>
              </div>
            ))}

          {((activeTab === 'states' && filteredStates.length === 0) ||
            (activeTab === 'clients' && filteredClients.length === 0) ||
            (activeTab === 'team' && filteredTeam.length === 0)) && (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching records found.
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default RankingsDrawer;
