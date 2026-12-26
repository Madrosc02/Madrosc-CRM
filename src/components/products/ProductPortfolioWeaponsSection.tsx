import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Flame,
  FlaskConical,
  Rocket,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingDown,
  Zap,
} from 'lucide-react';
import type {
  Customer,
  Invoice,
  Product,
  SpecialMoleculeDemand,
  SpecialMoleculeLaunchStatus,
} from '../../types';
import { formatINR } from '../../lib/currencyFormat';
import { savePcdProductOverride } from '../../lib/pcdUnitEconomics';
import {
  aggregateRankedSpecialDemands,
  compute90DaySchemeAdvisor,
  type AutoSchemeRecommendation,
} from '../../lib/portfolioWeaponsEngine';
import type { ProductMetrics } from '../../utils/productAnalytics';
import { useToast } from '../../contexts/ToastContext';

const LAUNCH_STATUS_OPTIONS: SpecialMoleculeLaunchStatus[] = [
  'Logged',
  'Vendor Sourcing',
  'Approved for Launch',
  'Launched',
];

const LAUNCH_STATUS_STYLES: Record<SpecialMoleculeLaunchStatus, string> = {
  Logged:
    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
  'Vendor Sourcing':
    'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  'Approved for Launch':
    'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  Launched:
    'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
};

interface AutoSchemeAdvisorProps {
  products: Product[];
  invoices: Invoice[];
  showAdminCost?: boolean;
  onOpenDossier: (product: Product) => void;
}

export const AutoSchemeAdvisorBanner: React.FC<AutoSchemeAdvisorProps> = ({
  products,
  invoices,
  showAdminCost = false,
  onOpenDossier,
}) => {
  const { addToast } = useToast();
  const [expanded, setExpanded] = useState(true);

  const recommendations = useMemo(
    () => compute90DaySchemeAdvisor({ products, invoices }),
    [products, invoices],
  );

  const handleApproveScheme = (rec: AutoSchemeRecommendation) => {
    savePcdProductOverride(rec.product.id, { schemeLabel: rec.recommendedScheme });
    window.dispatchEvent(new Event('pcd-product-overrides-updated'));
    addToast(
      showAdminCost
        ? `Activated ${rec.recommendedScheme} clearance scheme for ${rec.product.brandName} (${rec.projectedNetMarginPct.toFixed(1)}% protected margin).`
        : `Activated ${rec.recommendedScheme} clearance scheme for ${rec.product.brandName}.`,
      'success',
    );
  };

  if (recommendations.length === 0) {
    return (
      <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-semibold text-emerald-900 dark:text-emerald-200">
            90-Day Velocity &amp; Auto-Scheme Advisor:
          </span>
          <span className="text-emerald-700 dark:text-emerald-300">
            All active portfolio SKUs are healthy or already running margin-safe clearance schemes (&ge;18% floor).
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-gradient-to-r from-amber-50/90 via-white to-orange-50/70 dark:from-[#161c2e] dark:via-[#12192b] dark:to-[#1a1829] shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-amber-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                90-Day Velocity &amp; Auto-Scheme Advisor
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-bold">
                {recommendations.length} SKUs Flagged
              </span>
              {showAdminCost && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                  <ShieldCheck className="w-3 h-3" /> Strict &ge;18.0% Net Margin Floor Enforced
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              Scans 90-day billed boxes for Non-Moving (0 boxes) &amp; Slow-Moving (&gt;30% drop) SKUs with safe margin clearance slabs
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-3 py-1 rounded-lg border border-amber-300 dark:border-slate-700 bg-white dark:bg-[#0e1525] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          {expanded ? 'Collapse Advisor' : `Show ${recommendations.length} Suggestions`}
        </button>
      </div>

      {expanded && (
        <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {recommendations.map((rec) => (
            <div
              key={rec.product.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1525] p-3.5 flex flex-col justify-between gap-2.5 shadow-xs"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenDossier(rec.product)}
                    className="text-left group cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-blue-500">
                        {rec.product.brandName}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          rec.status === 'Non-Moving'
                            ? 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                            : 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                        }`}
                      >
                        {rec.status === 'Non-Moving' ? (
                          '0 Boxes in 90d'
                        ) : (
                          <span className="inline-flex items-center gap-0.5">
                            <TrendingDown className="w-2.5 h-2.5" />
                            {rec.dropPct !== null ? `${rec.dropPct}%` : `${rec.qty90d} bx / 90d`}
                          </span>
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                      {rec.product.composition}
                    </p>
                  </button>

                  <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 shrink-0">
                    {rec.availableBoxes} bx stock
                  </span>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  {rec.rationale}
                </p>

                <div className={`grid ${showAdminCost ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5 pt-1 text-[10px] font-mono`}>
                  <div className="p-1.5 rounded bg-slate-50 dark:bg-[#141e33] border border-slate-200/70 dark:border-slate-800">
                    <span className="text-slate-400 block uppercase">Current</span>
                    <strong className="text-slate-800 dark:text-slate-200">{rec.currentScheme}</strong>
                  </div>
                  <div className="p-1.5 rounded bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800">
                    <span className="text-indigo-500 dark:text-indigo-300 block uppercase">Suggested</span>
                    <strong className="text-indigo-700 dark:text-indigo-200">{rec.recommendedScheme}</strong>
                  </div>
                  {showAdminCost && (
                    <div className="p-1.5 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                      <span className="text-emerald-600 dark:text-emerald-400 block uppercase">New Margin</span>
                      <strong className="text-emerald-700 dark:text-emerald-300">
                        {rec.projectedNetMarginPct.toFixed(1)}%
                      </strong>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleApproveScheme(rec)}
                className="w-full py-1.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Approve &amp; Activate {rec.recommendedScheme}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

interface SeasonalSpotlightProps {
  products: Product[];
  metricsMap: Map<string, ProductMetrics>;
  totalPartnersCount: number;
  onOpenDossier: (product: Product) => void;
}

export const SeasonalNewLaunchSpotlight: React.FC<SeasonalSpotlightProps> = ({
  products,
  metricsMap,
  totalPartnersCount,
  onOpenDossier,
}) => {
  const spotlightProducts = useMemo(() => {
    return products
      .filter((p) => {
        if (p.status === 'Inactive') return false;
        const tag = metricsMap.get(p.id)?.economics.lifecycleTag;
        return tag === 'Seasonal Peak' || tag === 'New Launch';
      })
      .sort((a, b) => {
        const tagA = metricsMap.get(a.id)?.economics.lifecycleTag || 'Standard';
        const tagB = metricsMap.get(b.id)?.economics.lifecycleTag || 'Standard';
        if (tagA !== tagB) return tagA === 'New Launch' ? -1 : 1;
        return (metricsMap.get(b.id)?.buyers.length || 0) - (metricsMap.get(a.id)?.buyers.length || 0);
      });
  }, [products, metricsMap]);

  if (spotlightProducts.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1525] p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 flex items-center justify-center">
            <Rocket className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Seasonal &amp; New Launch Spotlight
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Portfolio partner adoption % across {totalPartnersCount} active franchise territories
            </p>
          </div>
        </div>
        <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-semibold">
          {spotlightProducts.length} Priority Focus SKUs
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {spotlightProducts.slice(0, 8).map((p) => {
          const m = metricsMap.get(p.id);
          if (!m) return null;
          const isNewLaunch = m.economics.lifecycleTag === 'New Launch';
          const denom = Math.max(1, totalPartnersCount);
          const buyerCount = m.buyers.length;
          const adoptionPct = Math.min(100, Math.round((buyerCount / denom) * 100));

          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpenDossier(p)}
              className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33]/80 p-3 hover:border-blue-400 dark:hover:border-blue-500 transition-all cursor-pointer space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {p.brandName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {p.segment || 'General'} · {p.packing}
                  </p>
                </div>
                <span
                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                    isNewLaunch
                      ? 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800'
                      : 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                  }`}
                >
                  {isNewLaunch ? <Rocket className="w-2.5 h-2.5" /> : <Sun className="w-2.5 h-2.5" />}
                  {m.economics.lifecycleTag}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Partner Adoption</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {buyerCount}/{denom} ({adoptionPct}%)
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      adoptionPct >= 50
                        ? 'bg-emerald-500'
                        : adoptionPct >= 25
                          ? 'bg-blue-500'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${Math.max(4, adoptionPct)}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
                <span className="truncate">
                  {m.economics.peakSeasonMonths.length > 0
                    ? `Peak: ${m.economics.peakSeasonMonths.join(', ')}`
                    : 'All-Year Push'}
                </span>
                <span className="font-mono font-bold text-blue-600 dark:text-blue-400 shrink-0">
                  {formatINR(m.economics.netPcdRate)}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface SpecialDemandRadarProps {
  specialDemands: SpecialMoleculeDemand[];
  customers: Customer[];
  isSuperAdmin?: boolean;
  onUpdateStatus: (id: string, status: SpecialMoleculeLaunchStatus) => Promise<void>;
}

export const SpecialDemandNewLaunchRadar: React.FC<SpecialDemandRadarProps> = ({
  specialDemands,
  customers,
  isSuperAdmin = false,
  onUpdateStatus,
}) => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [statusFilter, setStatusFilter] = useState<'All' | SpecialMoleculeLaunchStatus>('All');

  const customerMap = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

  const rankedCandidates = useMemo(
    () => aggregateRankedSpecialDemands(specialDemands),
    [specialDemands],
  );

  const filteredAuditRows = useMemo(() => {
    return specialDemands
      .filter((d) => statusFilter === 'All' || d.launchStatus === statusFilter)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [specialDemands, statusFilter]);

  const highPriorityCount = rankedCandidates.filter((c) => c.isHighPriorityLaunchCandidate).length;

  const handleStatusChange = async (id: string, nextStatus: SpecialMoleculeLaunchStatus) => {
    await onUpdateStatus(id, nextStatus);
    addToast(`Launch status updated to ${nextStatus}.`, 'success');
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1525] shadow-sm overflow-hidden">
      {/* Section Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
            <FlaskConical className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Special Customer Demand &amp; New Launch Radar
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 text-[10px] font-bold">
                {rankedCandidates.length} Unique Molecules
              </span>
              {highPriorityCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                  <Flame className="w-3 h-3" /> {highPriorityCount} High-Priority Launch Candidate
                  {highPriorityCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Captures mid-call partner molecule requests (&ge;3 partners or &ge;500 monthly boxes auto-flagged for NPD launch)
            </p>
          </div>
        </div>
      </div>

      {/* Part A: Top Demanded Compositions (Auto-Ranked) */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-violet-500" />
            Top Demanded Compositions (Auto-Ranked by Box Demand &amp; Partner Pull)
          </h3>
        </div>

        {rankedCandidates.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141e33] text-xs text-slate-500 dark:text-slate-400 text-center">
            No special molecule requests captured yet. Use &ldquo;+ Record Special Demand&rdquo; in Call Mode or Client Dossier.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {rankedCandidates.slice(0, 6).map((cand) => (
              <div
                key={cand.key}
                className={`rounded-xl p-3.5 border transition-colors ${
                  cand.isHighPriorityLaunchCandidate
                    ? 'border-violet-400/80 dark:border-violet-600/70 bg-violet-50/50 dark:bg-violet-950/25'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#141e33]/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                      {cand.saltComposition}
                    </p>
                    <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                      {cand.strength} · {cand.dosageForm}
                    </p>
                  </div>

                  {cand.isHighPriorityLaunchCandidate && (
                    <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-violet-600 to-rose-600 text-white text-[10px] font-bold shadow-xs">
                      <Flame className="w-3 h-3" />
                      High-Priority Launch Candidate
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 mt-2.5 text-[11px]">
                  <div className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 uppercase block">Requesting Partners</span>
                    <strong className="font-mono text-slate-900 dark:text-white">
                      {cand.requestingPartnersCount} Partners
                    </strong>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 uppercase block">Est. Monthly Demand</span>
                    <strong className="font-mono text-violet-700 dark:text-violet-300">
                      {cand.totalEstMonthlyBoxes.toLocaleString('en-IN')} boxes/mo
                    </strong>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                  <span className="truncate">
                    Reps:{' '}
                    {Array.from(new Set(cand.demands.map((d) => d.executiveName).filter(Boolean))).join(', ')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded border font-bold ${LAUNCH_STATUS_STYLES[cand.latestStatus]}`}>
                      {cand.latestStatus}
                    </span>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/purchase/vendors?q=${encodeURIComponent(cand.saltComposition)}`)
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer"
                      >
                        Find Approved Plants
                        <ArrowRight className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Part B: Full Demand Audit Table */}
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Full Demand Audit Log ({filteredAuditRows.length} entries)
          </h3>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['All', ...LAUNCH_STATUS_OPTIONS] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                  statusFilter === status
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-slate-50 dark:bg-[#141e33] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-violet-400'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#141e33] border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3">Salt &amp; Strength</th>
                <th className="py-2.5 px-3">Packing &amp; Form</th>
                <th className="py-2.5 px-3">Demanding Partner (State)</th>
                <th className="py-2.5 px-3">Recorded By</th>
                <th className="py-2.5 px-3 text-right">Est. Monthly Boxes</th>
                <th className="py-2.5 px-3">Remarks</th>
                <th className="py-2.5 px-3">Launch Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAuditRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No special demand records match status filter &ldquo;{statusFilter}&rdquo;.
                  </td>
                </tr>
              ) : (
                filteredAuditRows.map((row) => {
                  const partner = customerMap.get(row.partnerId);
                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-[#141e33]/60 transition-colors"
                    >
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-900 dark:text-white">{row.saltComposition}</p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{row.strength}</p>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{row.packingType}</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {row.dosageForm}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {partner?.firmName || 'Franchise Partner'}
                          </span>
                          {partner?.state && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                              {partner.state}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-700 dark:text-slate-300">
                        {row.executiveName}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-violet-700 dark:text-violet-300 tabular-nums">
                        {row.estMonthlyBoxes.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-[240px]">
                        {row.remark || <span className="text-slate-400 italic">—</span>}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={row.launchStatus}
                          onChange={(e) =>
                            handleStatusChange(row.id, e.target.value as SpecialMoleculeLaunchStatus)
                          }
                          aria-label={`Launch status for ${row.saltComposition}`}
                          className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer focus:outline-none focus:ring-2 focus:ring-violet-500/30 ${LAUNCH_STATUS_STYLES[row.launchStatus]}`}
                        >
                          {LAUNCH_STATUS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/purchase/vendors?q=${encodeURIComponent(row.saltComposition)}`)
                            }
                            className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            Find Approved Plants →
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
