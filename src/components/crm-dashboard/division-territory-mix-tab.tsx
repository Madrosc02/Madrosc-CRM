import React from 'react'
import { ArrowRight, Download, Eye, EyeOff, Lock, MapPin, Package, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatLakh } from './format'
import type {
  DivisionRevenueSlice,
  GrowthBridgeSummary,
  TerritoryPerformance,
  TopSkuMetric,
} from './types'
import type { TerritoryCommandSummary } from '@/lib/territoryIntelligence'

interface DivisionTerritoryMixTabProps {
  periodBadgeLabel: string
  totalRevenue: number
  divisionRevenueMix: DivisionRevenueSlice[]
  topSkus: TopSkuMetric[]
  avgSkusPerPartner: number
  singleSkuPartnerCount: number
  territories: TerritoryPerformance[]
  territoryCommandSummary: TerritoryCommandSummary
  growthBridge: GrowthBridgeSummary
  vacantWithActiveLeadsCount: number
  activePartnersCount: number
  totalPartnersCount: number
  catalogSkuCount: number
  isSuperAdmin: boolean
  showSuperAdminMargin: boolean
  onToggleSuperAdminMargin: () => void
  onNavigateProducts: () => void
  onNavigateTerritoryAnalytics: (focus?: string) => void
  onNavigateLeads: () => void
  onExportVacantCsv: () => void
}

export const DivisionTerritoryMixTab: React.FC<DivisionTerritoryMixTabProps> = ({
  periodBadgeLabel,
  totalRevenue,
  divisionRevenueMix,
  topSkus,
  avgSkusPerPartner,
  singleSkuPartnerCount,
  territories,
  territoryCommandSummary,
  growthBridge,
  vacantWithActiveLeadsCount,
  activePartnersCount,
  totalPartnersCount,
  catalogSkuCount,
  isSuperAdmin,
  showSuperAdminMargin,
  onToggleSuperAdminMargin,
  onNavigateProducts,
  onNavigateTerritoryAnalytics,
  onNavigateLeads,
  onExportVacantCsv,
}) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 h-full">
      {/* Left Half: Division Mix + Top 5 Selling SKUs */}
      <div className="flex flex-col gap-3.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white">
              Division Revenue &amp; Top SKUs
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {periodBadgeLabel} · Avg {avgSkusPerPartner} SKUs/partner
              {singleSkuPartnerCount > 0 ? ` · ${singleSkuPartnerCount} narrow basket` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isSuperAdmin && (
              <button
                type="button"
                onClick={onToggleSuperAdminMargin}
                title="Toggle confidential gross margin % (Super Admin only — hidden by default for screen-share safety)"
                className={cn(
                  'inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-semibold cursor-pointer',
                  showSuperAdminMargin
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400',
                )}
              >
                {showSuperAdminMargin ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                Margin
              </button>
            )}
            <span className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
              {formatLakh(totalRevenue)}
            </span>
          </div>
        </div>

        {/* Division Horizontal Bars */}
        {divisionRevenueMix.length === 0 || totalRevenue <= 0 ? (
          <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            No billed division revenue in this scope.
          </div>
        ) : (
          <div className="space-y-2">
            {divisionRevenueMix.map((slice, idx) => (
              <div key={slice.division} className="space-y-1">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {slice.division}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 shrink-0 ml-2">
                    <strong className="text-slate-900 dark:text-white">{formatLakh(slice.amount)}</strong> · {slice.sharePct}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width] duration-300',
                      idx === 0
                        ? 'bg-[#0F1E3D] dark:bg-blue-500'
                        : idx === 1
                          ? 'bg-[#1E3A8A]/80 dark:bg-blue-400/80'
                          : idx === 2
                            ? 'bg-slate-600 dark:bg-slate-400'
                            : 'bg-slate-400 dark:bg-slate-500',
                    )}
                    style={{ width: `${Math.max(3, slice.sharePct)}%` }}
                  />
                </div>
              </div>
            ))}
            {divisionRevenueMix.length === 1 && /other/i.test(divisionRevenueMix[0].division) && (
              <button
                type="button"
                onClick={onNavigateProducts}
                className="w-full inline-flex items-center justify-center rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
              >
                Tag products to divisions in /products to unlock split →
              </button>
            )}
          </div>
        )}

        {/* Top 5 Selling SKUs OR Top Billing Territories fallback */}
        <div className="rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-3 space-y-2 mt-auto">
          <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Package className="size-3" />
              {topSkus.length > 0 ? 'Top Selling Brands' : 'Top Billing Territories'}
            </span>
            <span className="tabular-nums">{catalogSkuCount} catalog SKUs</span>
          </div>

          {topSkus.length > 0 ? (
            <div className="space-y-1.5">
              {topSkus.slice(0, 5).map((sku) => (
                <div key={sku.brandName} className="flex items-center justify-between gap-2 text-xs tabular-nums">
                  <div className="min-w-0 flex-1">
                    <span className="truncate font-medium text-slate-800 dark:text-slate-200 block">
                      {sku.brandName}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      {sku.division} · {sku.partnerCount} {sku.partnerCount === 1 ? 'partner' : 'partners'} · {sku.units} qty
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-right">
                    {isSuperAdmin && showSuperAdminMargin && sku.grossMarginPct !== null && sku.grossMarginPct !== undefined && (
                      <span className="rounded bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {sku.grossMarginPct}% GM
                      </span>
                    )}
                    <span className="font-semibold text-slate-900 dark:text-white w-14 text-right">
                      {formatLakh(sku.revenue)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-1.5">
              {territories
                .filter((t) => t.billed > 0)
                .sort((a, b) => b.billed - a.billed)
                .slice(0, 4)
                .map((t) => {
                  const share = totalRevenue > 0 ? Math.round((t.billed / totalRevenue) * 100) : 0
                  return (
                    <div key={t.state} className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {t.state}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="hidden sm:block h-1.5 w-14 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full rounded-full bg-[#0F1E3D] dark:bg-blue-500"
                            style={{ width: `${Math.max(6, share)}%` }}
                          />
                        </div>
                        <span className="font-semibold text-slate-900 dark:text-white w-14 text-right">
                          {formatLakh(t.billed)}
                        </span>
                      </div>
                    </div>
                  )
                })}
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-700/70 tabular-nums">
                Active Accounts: <strong className="text-slate-800 dark:text-slate-200">{activePartnersCount}/{totalPartnersCount}</strong>
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Right Half: Interactive Territory Coverage Command + Growth Funnel Overlap */}
      <div className="flex flex-col justify-between gap-3 md:border-l md:border-slate-200 dark:md:border-slate-800 md:pl-5 min-w-0">
        <div>
          <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white">
            Territory Coverage Command
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            36 States &amp; UTs · {territoryCommandSummary.totalDistricts} districts (click any tile to inspect)
          </p>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onNavigateTerritoryAnalytics('monopoly')}
            className="w-full flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:border-[#1E3A8A]/40 hover:bg-blue-50/30 dark:hover:bg-slate-800 px-3 py-2.5 text-left transition-colors cursor-pointer"
          >
            <div>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Lock className="size-3 text-[#1E3A8A] dark:text-blue-400" /> Monopoly Districts
              </span>
              <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                {territoryCommandSummary.monopolyDistrictCount}
              </p>
            </div>
            <span className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
              {formatLakh(territoryCommandSummary.monopolyBusinessTotal)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTerritoryAnalytics('non-monopoly')}
            className="w-full flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:border-[#1E3A8A]/40 hover:bg-blue-50/30 dark:hover:bg-slate-800 px-3 py-2.5 text-left transition-colors cursor-pointer"
          >
            <div>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Users className="size-3 text-emerald-600 dark:text-emerald-400" /> Non-Monopoly
              </span>
              <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                {territoryCommandSummary.nonMonopolyDistrictCount}{' '}
                <span className="text-[11px] font-medium text-slate-500">
                  ({territoryCommandSummary.nonMonopolyPartnerCount} pts)
                </span>
              </p>
            </div>
            <span className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
              {formatLakh(territoryCommandSummary.nonMonopolyBusinessTotal)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTerritoryAnalytics('vacant')}
            className="w-full flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:border-amber-400/60 hover:bg-amber-50/30 dark:hover:bg-slate-800 px-3 py-2.5 text-left transition-colors cursor-pointer"
          >
            <div>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <MapPin className="size-3 text-amber-600 dark:text-amber-400" /> Vacant Districts
              </span>
              <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                {territoryCommandSummary.vacantDistrictCount}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums block">
                of {territoryCommandSummary.totalDistricts} total
              </span>
              {growthBridge.available && vacantWithActiveLeadsCount > 0 && (
                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {vacantWithActiveLeadsCount} have active leads
                </span>
              )}
            </div>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onExportVacantCsv}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="size-3.5" />
            Vacant CSV
          </button>
          {growthBridge.available && (
            <button
              type="button"
              onClick={onNavigateLeads}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
            >
              Leads ({growthBridge.totalOpenLeads})
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigateTerritoryAnalytics()}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 px-2.5 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
          >
            Command
            <ArrowRight className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
