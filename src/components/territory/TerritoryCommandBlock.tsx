import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Download,
  Lock,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import {
  computeTerritoryCommandData,
  exportVacantDistrictsMetaAdsCsv,
  findMonopolyDistrictConflict,
  type DistrictAllocationCell,
  type StateTerritoryCommandRow,
} from '../../lib/territoryIntelligence';
import type { Customer, MonopolyStatus } from '../../types';

interface TerritoryCommandBlockProps {
  customers: Customer[];
  scopeMode?: 'priority' | 'all36';
  onScopeModeChange?: (mode: 'priority' | 'all36') => void;
}

type DrillDistrictFilter = 'all' | 'Monopoly' | 'Non-Monopoly' | 'Vacant';

export const TerritoryCommandBlock: React.FC<TerritoryCommandBlockProps> = ({
  customers,
  scopeMode = 'all36',
  onScopeModeChange,
}) => {
  const {
    customers: allCustomers,
    assignTerritoryToCustomer,
    openDetailModal,
    openAddCustomerModal,
  } = useApp();
  const { getDistrictAvailability } = useLeads();
  const { addToast } = useToast();

  const [internalScope, setInternalScope] = useState<'priority' | 'all36'>('all36');
  const effectiveScope = onScopeModeChange ? scopeMode : internalScope;
  const setEffectiveScope = onScopeModeChange ?? setInternalScope;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStateName, setSelectedStateName] = useState<string | null>(null);
  const [districtFilter, setDistrictFilter] = useState<DrillDistrictFilter>('all');

  // Assign Partner to District modal state
  const [assignTarget, setAssignTarget] = useState<{
    state: string;
    district: string;
    defaultType: MonopolyStatus;
  } | null>(null);
  const [assignPartnerId, setAssignPartnerId] = useState('');
  const [assignType, setAssignType] = useState<MonopolyStatus>('Monopoly');
  const [isAssigning, setIsAssigning] = useState(false);

  const summary = useMemo(
    () =>
      computeTerritoryCommandData({
        customers,
        scopeMode: effectiveScope,
      }),
    [customers, effectiveScope],
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return summary.rows;
    return summary.rows.filter(
      (r) =>
        r.state.toLowerCase().includes(q) ||
        r.districts.some(
          (d) =>
            d.district.toLowerCase().includes(q) ||
            d.monopolyPartners.some((p) => (p.firmName || '').toLowerCase().includes(q)) ||
            d.nonMonopolyPartners.some((p) => (p.firmName || '').toLowerCase().includes(q)),
        ),
    );
  }, [summary.rows, searchQuery]);

  const activeDrillRow: StateTerritoryCommandRow | null = useMemo(() => {
    if (!selectedStateName) return null;
    return summary.rows.find((r) => r.state === selectedStateName) || null;
  }, [summary.rows, selectedStateName]);

  const drillDistricts = useMemo(() => {
    if (!activeDrillRow) return [];
    const q = searchQuery.trim().toLowerCase();
    return activeDrillRow.districts.filter((d) => {
      if (districtFilter !== 'all' && d.occupancyType !== districtFilter) return false;
      if (q && !activeDrillRow.state.toLowerCase().includes(q)) {
        const matchDist = d.district.toLowerCase().includes(q);
        const matchPartner =
          d.monopolyPartners.some((p) => (p.firmName || '').toLowerCase().includes(q)) ||
          d.nonMonopolyPartners.some((p) => (p.firmName || '').toLowerCase().includes(q));
        return matchDist || matchPartner;
      }
      return true;
    });
  }, [activeDrillRow, districtFilter, searchQuery]);

  const assignConflict = useMemo(() => {
    if (!assignTarget || !assignPartnerId) return null;
    return findMonopolyDistrictConflict({
      customers: allCustomers,
      targetState: assignTarget.state,
      targetDistrict: assignTarget.district,
      targetType: assignType,
      excludeCustomerId: assignPartnerId,
    });
  }, [allCustomers, assignTarget, assignPartnerId, assignType]);

  const openAssignModal = (cell: DistrictAllocationCell, preferredType: MonopolyStatus = 'Monopoly') => {
    const existingConflict = findMonopolyDistrictConflict({
      customers: allCustomers,
      targetState: cell.state,
      targetDistrict: cell.district,
      targetType: 'Monopoly',
    });
    const safeDefault: MonopolyStatus = existingConflict ? 'Non-Monopoly' : preferredType;
    setAssignTarget({ state: cell.state, district: cell.district, defaultType: safeDefault });
    setAssignType(safeDefault);
    setAssignPartnerId('');
  };

  const handleConfirmAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget || !assignPartnerId || isAssigning) return;
    if (assignConflict) {
      addToast(
        `Blocked: ${assignConflict.conflictCustomer.firmName} already holds Monopoly rights in ${assignConflict.district}, ${assignConflict.state}.`,
        'error',
      );
      return;
    }

    setIsAssigning(true);
    try {
      await assignTerritoryToCustomer(assignPartnerId, {
        state: assignTarget.state,
        district: assignTarget.district,
        monopolyStatus: assignType,
      });
      const partner = allCustomers.find((c) => c.id === assignPartnerId);
      addToast(
        `Assigned ${partner?.firmName || 'Partner'} to ${assignTarget.district}, ${assignTarget.state} (${assignType})`,
        'success',
      );
      setAssignTarget(null);
    } catch (err: any) {
      addToast(err?.message || 'Failed to assign partner to district.', 'error');
    } finally {
      setIsAssigning(false);
    }
  };

  const handleCreateNewInDistrict = () => {
    if (!assignTarget) return;
    const { state, district } = assignTarget;
    const targetType = assignConflict ? 'Non-Monopoly' : assignType;
    setAssignTarget(null);
    openAddCustomerModal({
      state,
      district,
      monopolyStatus: targetType,
    });
  };

  const activeAssignableCustomers = useMemo(
    () =>
      [...allCustomers]
        .filter((c) => c.tier !== 'Dead')
        .sort((a, b) => (a.firmName || a.name).localeCompare(b.firmName || b.name)),
    [allCustomers],
  );

  return (
    <section
      id="territory-command-block"
      className="bg-white dark:bg-[#0e1525] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-5"
    >
      {/* Header & Scope Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 border border-purple-200/80 dark:border-purple-800/60">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Territory Command Block
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/80 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800/50">
              Monopoly vs. Non-Monopoly vs. Vacant
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Strict single-partner district lock for Monopoly allocations, multi-partner tracking for Non-Monopoly, and vacant district acquisition pipeline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex bg-slate-100 dark:bg-[#141e33] p-1 rounded-lg border border-slate-200/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setEffectiveScope('all36')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                effectiveScope === 'all36'
                  ? 'bg-white dark:bg-[#1b2845] text-purple-700 dark:text-purple-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              All 36 States &amp; UTs
            </button>
            <button
              type="button"
              onClick={() => setEffectiveScope('priority')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                effectiveScope === 'priority'
                  ? 'bg-white dark:bg-[#1b2845] text-purple-700 dark:text-purple-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Priority Target States
            </button>
          </div>
        </div>
      </div>

      {/* 3 Summary Cards: Monopoly / Non-Monopoly / Vacant */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Monopoly Districts Card */}
        <div className="rounded-xl border border-purple-200/90 dark:border-purple-800/60 bg-gradient-to-br from-purple-50/90 via-white to-white dark:from-purple-950/35 dark:via-[#141e33] dark:to-[#0e1525] p-4 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                <Lock className="w-3.5 h-3.5" />
                Monopoly Districts
              </span>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {summary.monopolyDistrictCount}
                </span>
                <span className="text-xs font-semibold text-purple-700 dark:text-purple-300 tabular-nums">
                  of {summary.totalDistricts} districts
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200 tabular-nums">
              {summary.combinedBusinessTotal > 0
                ? `${Math.round((summary.monopolyBusinessTotal / summary.combinedBusinessTotal) * 100)}% share`
                : 'Exclusive Lock'}
            </span>
          </div>
          <div className="mt-3 pt-2.5 border-t border-purple-200/60 dark:border-purple-800/40 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Combined ₹ Business</span>
            <span className="font-mono font-bold text-purple-800 dark:text-purple-200 tabular-nums">
              {formatLakhs(summary.monopolyBusinessTotal)} ({formatINR(summary.monopolyBusinessTotal)})
            </span>
          </div>
        </div>

        {/* Non-Monopoly Districts Card */}
        <div className="rounded-xl border border-teal-200/90 dark:border-teal-800/60 bg-gradient-to-br from-teal-50/90 via-white to-white dark:from-teal-950/35 dark:via-[#141e33] dark:to-[#0e1525] p-4 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                <Users className="w-3.5 h-3.5" />
                Non-Monopoly Districts
              </span>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {summary.nonMonopolyDistrictCount}
                </span>
                <span className="text-xs font-semibold text-teal-700 dark:text-teal-300 tabular-nums">
                  {summary.nonMonopolyPartnerCount} active partner{summary.nonMonopolyPartnerCount === 1 ? '' : 's'}
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200">
              Multi-Partner Open
            </span>
          </div>
          <div className="mt-3 pt-2.5 border-t border-teal-200/60 dark:border-teal-800/40 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Combined ₹ Business</span>
            <span className="font-mono font-bold text-teal-800 dark:text-teal-200 tabular-nums">
              {formatLakhs(summary.nonMonopolyBusinessTotal)} ({formatINR(summary.nonMonopolyBusinessTotal)})
            </span>
          </div>
        </div>

        {/* Vacant Districts Card */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-gradient-to-br from-slate-50 via-white to-white dark:from-slate-800/60 dark:via-[#141e33] dark:to-[#0e1525] p-4 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <MapPin className="w-3.5 h-3.5" />
                Vacant Districts
              </span>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {summary.vacantDistrictCount}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  Open white-space
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              Meta Ads Ready
            </span>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                exportVacantDistrictsMetaAdsCsv(summary, effectiveScope);
                addToast(`Exported ${summary.vacantDistrictCount} vacant districts for Meta Ads.`, 'success');
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Vacant Districts for Meta Ads
            </button>
          </div>
        </div>
      </div>

      {/* Filter Input & Drill-down hint */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by State/UT, District, or Partner Firm..."
            className="w-full pl-9 pr-8 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#141e33] text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label="Clear territory search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-purple-500 inline-block" /> Monopoly (Single-Partner)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-teal-500 inline-block" /> Non-Monopoly (Shared)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 inline-block" /> Vacant (Open)
          </span>
        </div>
      </div>

      {/* State-Wise Combined & Split Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto custom-scrollbar">
          <table className="w-full text-xs text-left border-collapse min-w-[920px]">
            <thead className="bg-slate-50 dark:bg-[#141e33] border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 sticky top-0 z-10">
              <tr>
                <th className="py-3 px-3.5 font-semibold">State / UT</th>
                <th className="py-3 px-3 text-right font-semibold">Total Districts</th>
                <th className="py-3 px-3 text-right font-semibold text-purple-700 dark:text-purple-300">Monopoly</th>
                <th className="py-3 px-3 text-right font-semibold text-teal-700 dark:text-teal-300">Non-Monopoly</th>
                <th className="py-3 px-3 text-right font-semibold">Vacant</th>
                <th className="py-3 px-3 text-right font-semibold text-purple-700 dark:text-purple-300">Monopoly Business (₹)</th>
                <th className="py-3 px-3 text-right font-semibold text-teal-700 dark:text-teal-300">Non-Monopoly Business (₹)</th>
                <th className="py-3 px-3 text-right font-semibold">Combined State Business (₹)</th>
                <th className="py-3 px-3 text-right font-semibold">Monopoly Share %</th>
                <th className="py-3 px-3 text-center font-semibold">Drill-Down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-400">
                    No States/UTs match &ldquo;{searchQuery}&rdquo;.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const isSelected = selectedStateName === row.state;
                  return (
                    <tr
                      key={row.state}
                      onClick={() => setSelectedStateName(isSelected ? null : row.state)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-purple-50/60 dark:bg-purple-950/30'
                          : 'hover:bg-slate-50/80 dark:hover:bg-[#141e33]/70'
                      }`}
                    >
                      <td className="py-2.5 px-3.5 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        <span>{row.state}</span>
                        {row.isUT && (
                          <span className="ml-1.5 px-1.5 py-0.5 text-[10px] rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            UT
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300 font-medium">
                        {row.totalDistricts}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                          {row.monopolyCount}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                          {row.nonMonopolyCount}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-500 dark:text-slate-400 font-medium">
                        {row.vacantCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-purple-700 dark:text-purple-300 tabular-nums whitespace-nowrap">
                        {formatINR(row.monopolyBusiness)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">
                        {formatINR(row.nonMonopolyBusiness)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatINR(row.combinedBusiness)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {row.monopolySharePct.toFixed(1)}%
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-600 dark:text-purple-400">
                          {isSelected ? 'Hide' : 'Districts'}
                          {isSelected ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="bg-slate-100/90 dark:bg-[#141e33] border-t-2 border-slate-200 dark:border-slate-700 font-bold text-xs text-slate-900 dark:text-white">
              <tr>
                <td className="py-3 px-3.5">Total ({summary.rows.length} Regions)</td>
                <td className="py-3 px-3 text-right tabular-nums">{summary.totalDistricts}</td>
                <td className="py-3 px-3 text-right tabular-nums text-purple-700 dark:text-purple-300">{summary.monopolyDistrictCount}</td>
                <td className="py-3 px-3 text-right tabular-nums text-teal-700 dark:text-teal-300">{summary.nonMonopolyDistrictCount}</td>
                <td className="py-3 px-3 text-right tabular-nums">{summary.vacantDistrictCount}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-purple-700 dark:text-purple-300">{formatINR(summary.monopolyBusinessTotal)}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-teal-700 dark:text-teal-300">{formatINR(summary.nonMonopolyBusinessTotal)}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{formatINR(summary.combinedBusinessTotal)}</td>
                <td className="py-3 px-3 text-right tabular-nums">
                  {summary.combinedBusinessTotal > 0
                    ? `${((summary.monopolyBusinessTotal / summary.combinedBusinessTotal) * 100).toFixed(1)}%`
                    : '0.0%'}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Interactive State Drill-Down Panel */}
      {activeDrillRow && (
        <div className="rounded-xl border border-purple-200/80 dark:border-purple-800/60 bg-slate-50/70 dark:bg-[#141e33]/70 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                {activeDrillRow.state} — District Allocation Map ({activeDrillRow.totalDistricts} Districts)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {activeDrillRow.monopolyCount} Monopoly ({formatLakhs(activeDrillRow.monopolyBusiness)}) ·{' '}
                {activeDrillRow.nonMonopolyCount} Non-Monopoly ({formatLakhs(activeDrillRow.nonMonopolyBusiness)}) ·{' '}
                {activeDrillRow.vacantCount} Vacant
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'Monopoly', 'Non-Monopoly', 'Vacant'] as const).map((pill) => (
                <button
                  key={pill}
                  type="button"
                  onClick={() => setDistrictFilter(pill)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    districtFilter === pill
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-purple-600 dark:border-purple-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  {pill === 'all' ? `All (${activeDrillRow.totalDistricts})` : pill}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelectedStateName(null)}
                className="ml-2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close state drill-down"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 max-h-[360px] overflow-y-auto pr-1 custom-scrollbar">
            {drillDistricts.map((cell) => {
              if (cell.occupancyType === 'Monopoly') {
                const primaryPartner = cell.monopolyPartners[0];
                return (
                  <div
                    key={cell.district}
                    className="rounded-xl border border-purple-300/90 dark:border-purple-700/70 bg-purple-50/90 dark:bg-purple-950/35 p-3 flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-xs text-purple-950 dark:text-purple-100 leading-tight">
                          {cell.district}
                        </span>
                        <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-600 text-white">
                          Monopoly
                        </span>
                      </div>
                      {cell.monopolyPartners.map((p) => (
                        <button
                          key={p.customerId}
                          type="button"
                          onClick={() => openDetailModal(p.customer, 'profile')}
                          className="mt-1.5 text-left w-full group cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-purple-900 dark:text-purple-200 group-hover:underline truncate flex items-center gap-1">
                            {p.firmName}
                            <ArrowUpRight className="w-3 h-3 shrink-0 opacity-70" />
                          </p>
                          <p className="text-[11px] font-mono font-bold text-purple-700 dark:text-purple-300 tabular-nums">
                            {formatINR(p.revenueMTD)} MTD
                          </p>
                        </button>
                      ))}
                    </div>
                    {primaryPartner && cell.nonMonopolyPartners.length > 0 && (
                      <p className="text-[10px] text-teal-700 dark:text-teal-300 border-t border-purple-200/70 dark:border-purple-800/50 pt-1">
                        +{cell.nonMonopolyPartners.length} Non-Monopoly ({formatINR(cell.nonMonopolyBusiness)})
                      </p>
                    )}
                  </div>
                );
              }

              if (cell.occupancyType === 'Non-Monopoly') {
                const holdInfo = getDistrictAvailability(cell.state, cell.district);
                const hasAcquisitionHold = holdInfo?.availabilityStatus === 'Monopoly Reserved';
                return (
                  <div
                    key={cell.district}
                    className={`rounded-xl border p-3 flex flex-col justify-between gap-2 ${
                      hasAcquisitionHold
                        ? 'border-amber-300/90 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/25'
                        : 'border-teal-300/90 dark:border-teal-700/70 bg-teal-50/90 dark:bg-teal-950/35'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-xs text-teal-950 dark:text-teal-100 leading-tight">
                          {cell.district}
                        </span>
                        <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-teal-600 text-white">
                          Non-Monopoly
                        </span>
                      </div>
                      {hasAcquisitionHold && (
                        <div className="mt-1.5 rounded-md border border-amber-300 dark:border-amber-700/70 bg-amber-100/80 dark:bg-amber-950/60 px-2 py-1 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                          Monopoly Reserved (Acquisition Hold - Expires in {Math.max(1, Math.ceil(holdInfo?.hoursRemaining ?? 72))}h)
                          {holdInfo?.lockedByName ? ` · ${holdInfo.lockedByName}` : ''}
                        </div>
                      )}
                      <p className="text-xs font-semibold text-teal-900 dark:text-teal-200 mt-1.5 tabular-nums">
                        {cell.nonMonopolyPartners.length} Partner{cell.nonMonopolyPartners.length === 1 ? '' : 's'} ·{' '}
                        <span className="font-mono font-bold">{formatINR(cell.nonMonopolyBusiness)}</span>
                      </p>
                      <div className="mt-1 space-y-0.5">
                        {cell.nonMonopolyPartners.slice(0, 2).map((p) => (
                          <button
                            key={p.customerId}
                            type="button"
                            onClick={() => openDetailModal(p.customer, 'profile')}
                            className="block text-[11px] text-teal-800 dark:text-teal-300 hover:underline truncate text-left w-full cursor-pointer"
                          >
                            • {p.firmName} ({formatINR(p.revenueMTD)})
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openAssignModal(cell, 'Non-Monopoly')}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md border border-teal-300 dark:border-teal-700 bg-white/80 dark:bg-slate-900/60 text-[11px] font-semibold text-teal-800 dark:text-teal-200 hover:bg-teal-100/70 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Partner
                    </button>
                  </div>
                );
              }

              const holdInfo = getDistrictAvailability(cell.state, cell.district);
              const hasAcquisitionHold = holdInfo?.availabilityStatus === 'Monopoly Reserved';
              return (
                <div
                  key={cell.district}
                  className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 ${
                    hasAcquisitionHold
                      ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/30'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/60'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 leading-tight">
                        {cell.district}
                      </span>
                      {hasAcquisitionHold ? (
                        <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-800 border border-amber-400/50 dark:text-amber-200">
                          Monopoly Reserved (Acquisition Hold - Expires in {Math.max(1, Math.ceil(holdInfo?.hoursRemaining ?? 72))}h)
                        </span>
                      ) : (
                        <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                          Vacant
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {hasAcquisitionHold
                        ? `Soft-locked by ${holdInfo?.lockedByName || 'Prospect'} (${holdInfo?.assignedTo || 'Acquisition'})`
                        : 'Open for Monopoly or Non-Monopoly appointment'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAssignModal(cell, 'Monopoly')}
                    className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-purple-400 hover:text-purple-700 dark:hover:text-purple-300 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Assign Partner
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Assign Partner to District Modal */}
      {assignTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setAssignTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Assign Partner to District
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {assignTarget.district}, {assignTarget.state}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmAssign} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Territory Allocation Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Monopoly', 'Non-Monopoly'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setAssignType(mode)}
                      className={`py-2 px-3 rounded-lg border font-semibold transition-all cursor-pointer ${
                        assignType === mode
                          ? mode === 'Monopoly'
                            ? 'bg-purple-600 text-white border-purple-600'
                            : 'bg-teal-600 text-white border-teal-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {assignConflict && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Monopoly Guard Blocked</p>
                    <p className="mt-0.5">
                      <strong>{assignConflict.conflictCustomer.firmName}</strong> already holds Monopoly rights in{' '}
                      {assignConflict.district}, {assignConflict.state}. Switch to <strong>Non-Monopoly</strong> to co-assign.
                    </p>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Select Existing Partner
                </label>
                <select
                  value={assignPartnerId}
                  onChange={(e) => setAssignPartnerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Choose an active franchise partner...</option>
                  {activeAssignableCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.firmName} ({c.district}, {c.state})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleCreateNewInDistrict}
                  className="inline-flex items-center gap-1 text-purple-600 dark:text-purple-400 font-semibold hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Or Onboard New Partner Here
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignTarget(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!assignPartnerId || Boolean(assignConflict) || isAssigning}
                    className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isAssigning ? 'Assigning...' : 'Confirm Assignment'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};

export default TerritoryCommandBlock;
