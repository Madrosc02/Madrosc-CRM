import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Download, Lock, MapPin, ShieldCheck, Users } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { formatLakhs } from '../../lib/currencyFormat';
import {
  computeTerritoryCommandData,
  exportVacantDistrictsMetaAdsCsv,
} from '../../lib/territoryIntelligence';
import type { Customer } from '../../types';

interface TerritoryCommandSummaryCardProps {
  customers: Customer[];
}

export const TerritoryCommandSummaryCard: React.FC<TerritoryCommandSummaryCardProps> = ({
  customers,
}) => {
  const navigate = useNavigate();
  const { addToast } = useToast();

  const summary = useMemo(
    () => computeTerritoryCommandData({ customers, scopeMode: 'all36' }),
    [customers],
  );

  return (
    <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-purple-200/80 dark:border-purple-800/45 bg-purple-50/65 dark:bg-purple-950/25">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300">
            <ShieldCheck className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Territory Coverage Command (36 States &amp; UTs)
            </h3>
            <p className="text-xs text-muted-foreground">
              Monopoly exclusives vs. Non-Monopoly shared territories &amp; Meta Ads white-space
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              exportVacantDistrictsMetaAdsCsv(summary, 'all36');
              addToast(`Exported ${summary.vacantDistrictCount} vacant districts for Meta Ads.`, 'success');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Vacant CSV
          </button>
          <button
            type="button"
            onClick={() => navigate('/analytics?tab=territory')}
            className="inline-flex items-center gap-1 rounded-md bg-purple-600 hover:bg-purple-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            Open Command Block
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border">
        <div className="p-4 flex items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
              <Lock className="w-3 h-3" /> Monopoly Districts
            </span>
            <p className="text-xl font-bold text-foreground mt-1 tabular-nums">
              {summary.monopolyDistrictCount}
            </p>
          </div>
          <div className="text-right">
            <span className="text-[11px] text-muted-foreground block">MTD Business</span>
            <span className="text-sm font-mono font-bold text-purple-700 dark:text-purple-300 tabular-nums">
              {formatLakhs(summary.monopolyBusinessTotal)}
            </span>
          </div>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
              <Users className="w-3 h-3" /> Non-Monopoly Districts
            </span>
            <p className="text-xl font-bold text-foreground mt-1 tabular-nums">
              {summary.nonMonopolyDistrictCount}{' '}
              <span className="text-xs font-medium text-muted-foreground">
                ({summary.nonMonopolyPartnerCount} partners)
              </span>
            </p>
          </div>
          <div className="text-right">
            <span className="text-[11px] text-muted-foreground block">MTD Business</span>
            <span className="text-sm font-mono font-bold text-teal-700 dark:text-teal-300 tabular-nums">
              {formatLakhs(summary.nonMonopolyBusinessTotal)}
            </span>
          </div>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <MapPin className="w-3 h-3" /> Vacant Districts
            </span>
            <p className="text-xl font-bold text-foreground mt-1 tabular-nums">
              {summary.vacantDistrictCount}
            </p>
          </div>
          <div className="text-right">
            <span className="text-[11px] text-muted-foreground block">Addressable Base</span>
            <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
              {summary.totalDistricts} Total Districts
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
