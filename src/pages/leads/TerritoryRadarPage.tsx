import React, { useMemo, useState } from 'react';
import { Clock, Lock, MapPin, Search, ShieldCheck, Users } from 'lucide-react';
import { indianStates } from '../../data/indianStatesAndDistricts';
import { useLeads } from '../../contexts/LeadsContext';
import type { DistrictAvailabilityStatus } from '../../types';
import { TerritoryStatusPill } from '../../components/leads/TerritoryStatusPill';

export const TerritoryRadarPage: React.FC = () => {
  const { districtAvailabilityMap } = useLeads();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedState, setSelectedState] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | DistrictAvailabilityStatus>('All');

  const allDistricts = useMemo(
    () =>
      Array.from(districtAvailabilityMap.values()).sort(
        (a, b) => a.state.localeCompare(b.state) || a.district.localeCompare(b.district),
      ),
    [districtAvailabilityMap],
  );

  const summary = useMemo(() => {
    let vacant = 0;
    let nonMonopoly = 0;
    let reserved = 0;
    let locked = 0;
    for (const d of allDistricts) {
      if (d.availabilityStatus === 'Locked') locked++;
      else if (d.availabilityStatus === 'Monopoly Reserved') reserved++;
      else if (d.availabilityStatus === 'Non-Monopoly Open') nonMonopoly++;
      else vacant++;
    }
    return { total: allDistricts.length, vacant, nonMonopoly, reserved, locked };
  }, [allDistricts]);

  const filteredDistricts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allDistricts.filter((d) => {
      if (selectedState !== 'All' && d.state !== selectedState) return false;
      if (statusFilter !== 'All' && d.availabilityStatus !== statusFilter) return false;
      if (q) {
        const hay = `${d.district} ${d.state} ${d.lockedByName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allDistricts, selectedState, statusFilter, searchQuery]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Territory Availability Radar</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Live read-only checker across 36 States/UTs &amp; {summary.total} districts powered by <code>v_district_availability</code>
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'Vacant - Monopoly Available' ? 'All' : 'Vacant - Monopoly Available')}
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
          onClick={() => setStatusFilter(statusFilter === 'Non-Monopoly Open' ? 'All' : 'Non-Monopoly Open')}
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
          onClick={() => setStatusFilter(statusFilter === 'Monopoly Reserved' ? 'All' : 'Monopoly Reserved')}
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
          onClick={() => setStatusFilter(statusFilter === 'Locked' ? 'All' : 'Locked')}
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
            placeholder="Search any Indian district, state, or lock holder..."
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

      {/* District Table */}
      <div className="card-base overflow-hidden">
        <div className="max-h-[560px] overflow-y-auto overflow-x-auto custom-scrollbar">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/80 backdrop-blur text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">District</th>
                <th className="px-4 py-3">State / UT</th>
                <th className="px-4 py-3">Availability Status</th>
                <th className="px-4 py-3">Lock / Hold Holder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredDistricts.slice(0, 250).map((cell) => (
                <tr key={`${cell.state}::${cell.district}`} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5 font-semibold text-foreground flex items-center gap-1.5">
                    <MapPin className="size-3.5 text-muted-foreground shrink-0" />
                    {cell.district}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {cell.state}
                    {cell.isUt ? ' (UT)' : ''}
                  </td>
                  <td className="px-4 py-2.5">
                    <TerritoryStatusPill availability={cell} />
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {cell.availabilityStatus === 'Locked' ? (
                      <span>Active Monopoly Partner: <strong className="text-foreground">{cell.lockedByName}</strong></span>
                    ) : cell.availabilityStatus === 'Monopoly Reserved' ? (
                      <span>
                        Soft-Lock: <strong className="text-foreground">{cell.lockedByName}</strong> ({cell.assignedTo})
                      </span>
                    ) : cell.availabilityStatus === 'Non-Monopoly Open' ? (
                      <span>{cell.nonMonopolyCount} Non-Monopoly partner(s) · Open for Non-Monopoly</span>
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
            Showing first 250 of {filteredDistricts.length} matching districts. Filter by State or District name to narrow results.
          </div>
        )}
      </div>
    </div>
  );
};

export default TerritoryRadarPage;
