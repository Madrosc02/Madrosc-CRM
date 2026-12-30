import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  FlaskConical,
  MapPin,
  Package,
  Phone,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useLeads } from '../../contexts/LeadsContext';
import { useUserPermissions } from '../../hooks/useUserPermissions';
import { useToast } from '../../contexts/ToastContext';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import { filterProformasByWorkspace } from '../../lib/partnerProforma';
import {
  buildLatestActivityByLead,
  buildSmartAnalyticsInsights,
  computeAgingBuckets,
  computeChannelRoiRows,
  computeExecutiveCoachingRows,
  computeForecastMetrics,
  computeFunnelMetrics,
  computeStructuredLostReasons,
  computeTerritoryAndProductIntel,
  computeVelocityMetrics,
  computeWeeklyIntakeTrend,
  deriveExecutiveNames,
  filterLeadsByAnalyticsControls,
  formatCompactInrAxis,
  formatMinutesHuman,
  shiftMonthKey,
  type DateRangePreset,
} from '../../lib/acquisitionAnalyticsEngine';
import type { LeadSource } from '../../types';

type AnalyticsTabId = 'funnel' | 'channel_roi' | 'forecast' | 'territory' | 'coaching';

const TABS: {
  id: AnalyticsTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'funnel', label: 'Funnel & Velocity', icon: Filter },
  { id: 'channel_roi', label: 'Channel ROI & CAC', icon: DollarSign },
  { id: 'forecast', label: 'Weighted Forecast', icon: TrendingUp },
  { id: 'territory', label: 'Territory & Products', icon: MapPin },
  { id: 'coaching', label: 'Team Coaching & Lost Vault', icon: UserCheck },
];

const SIGNAL_BADGE_CLS: Record<string, string> = {
  'Top Closer': 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
  'High Connect': 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
  'Slow SLA': 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  'Follow-Up Gap': 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  Idle: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  Active: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const INSIGHT_TONE_CLS = {
  emerald: 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200',
  amber: 'border-amber-200 bg-[#FEF3C7] text-[#78350F] dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200',
  rose: 'border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-200',
  info: 'border-sky-200 bg-sky-50/80 text-sky-900 dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-200',
} as const;

export const AcquisitionAnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const { isSuperAdmin } = useUserPermissions();
  const {
    leads,
    leadActivities,
    leadProformas,
    sampleDispatches,
    rateApprovals,
    channelSpend,
    acquisitionTargets,
    availableSources,
    upsertChannelSpend,
  } = useLeads();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<AnalyticsTabId>('funnel');
  const [dateRange, setDateRange] = useState<DateRangePreset>('all');
  const [execFilter, setExecFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [includeBulkCsv, setIncludeBulkCsv] = useState<boolean>(true);
  const [hideEmptyChannels, setHideEmptyChannels] = useState<boolean>(true);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [spendDrafts, setSpendDrafts] = useState<Record<string, string>>({});
  const [coachSortKey, setCoachSortKey] = useState<'won' | 'connect' | 'sla' | 'leads' | 'stale'>('won');
  const [selectedRepName, setSelectedRepName] = useState<string | null>(null);
  const [selectedLostCode, setSelectedLostCode] = useState<string | null>(null);

  const execOptions = useMemo(
    () => deriveExecutiveNames({ leads, leadActivities, targets: acquisitionTargets }),
    [leads, leadActivities, acquisitionTargets],
  );

  const acquisitionProformas = useMemo(
    () => filterProformasByWorkspace(leadProformas, 'acquisition'),
    [leadProformas],
  );

  const filteredLeads = useMemo(
    () =>
      filterLeadsByAnalyticsControls({
        leads,
        dateRange,
        execFilter,
        sourceFilter,
        includeBulkCsv,
      }),
    [leads, dateRange, execFilter, sourceFilter, includeBulkCsv],
  );

  const latestActivityMap = useMemo(
    () => buildLatestActivityByLead(leadActivities),
    [leadActivities],
  );

  const velocityStats = useMemo(() => computeVelocityMetrics(filteredLeads), [filteredLeads]);

  const { funnelSteps, barData } = useMemo(
    () => computeFunnelMetrics(filteredLeads, latestActivityMap),
    [filteredLeads, latestActivityMap],
  );

  const agingBuckets = useMemo(() => computeAgingBuckets(filteredLeads), [filteredLeads]);
  const weeklyTrend = useMemo(() => computeWeeklyIntakeTrend(filteredLeads), [filteredLeads]);

  const channelRoiAll = useMemo(
    () =>
      computeChannelRoiRows({
        leads: filteredLeads,
        channelSpend,
        availableSources,
        monthKey: selectedMonthKey,
        sampleDispatches,
        proformas: acquisitionProformas,
      }),
    [filteredLeads, channelSpend, availableSources, selectedMonthKey, sampleDispatches, acquisitionProformas],
  );

  const visibleChannelRows = useMemo(() => {
    const base = hideEmptyChannels
      ? channelRoiAll.filter((r) => r.leads > 0 || r.spend > 0)
      : channelRoiAll;
    return [...base].sort((a, b) => b.leads - a.leads || b.pipelineValue - a.pipelineValue);
  }, [channelRoiAll, hideEmptyChannels]);

  const channelTotals = useMemo(() => {
    const totalSpend = channelRoiAll.reduce((s, r) => s + r.spend, 0);
    const totalLeads = channelRoiAll.reduce((s, r) => s + r.leads, 0);
    const totalQualified = channelRoiAll.reduce((s, r) => s + r.qualified, 0);
    const totalPipeline = channelRoiAll.reduce((s, r) => s + r.pipelineValue, 0);
    const activeChannels = channelRoiAll.filter((r) => r.leads > 0 || r.spend > 0).length;
    const topSource = [...channelRoiAll].sort((a, b) => b.leads - a.leads)[0]?.source || '—';
    return {
      totalSpend,
      blendedCpl: totalLeads > 0 && totalSpend > 0 ? Math.round(totalSpend / totalLeads) : 0,
      blendedCpql: totalQualified > 0 && totalSpend > 0 ? Math.round(totalSpend / totalQualified) : 0,
      totalPipeline,
      activeChannels,
      topSource,
    };
  }, [channelRoiAll]);

  const forecast = useMemo(
    () =>
      computeForecastMetrics({
        leads: filteredLeads,
        proformas: acquisitionProformas,
        latestActivityMap,
        targets: acquisitionTargets,
        monthKey: selectedMonthKey,
      }),
    [filteredLeads, acquisitionProformas, latestActivityMap, acquisitionTargets, selectedMonthKey],
  );

  const coachingRows = useMemo(
    () =>
      computeExecutiveCoachingRows({
        leads: filteredLeads,
        leadActivities,
        proformas: acquisitionProformas,
        sampleDispatches,
        targets: acquisitionTargets,
      }),
    [filteredLeads, leadActivities, acquisitionProformas, sampleDispatches, acquisitionTargets],
  );

  const sortedCoachingRows = useMemo(() => {
    const list = [...coachingRows];
    list.sort((a, b) => {
      if (coachSortKey === 'connect') return b.connectRate - a.connectRate || b.attempts - a.attempts;
      if (coachSortKey === 'sla') return b.slaPct - a.slaPct || b.assigned - a.assigned;
      if (coachSortKey === 'leads') return b.assigned - a.assigned;
      if (coachSortKey === 'stale') return b.staleCount - a.staleCount;
      return b.convertedCount - a.convertedCount || b.assigned - a.assigned;
    });
    return list;
  }, [coachingRows, coachSortKey]);

  const coachingSummary = useMemo(() => {
    const totalAttempts = coachingRows.reduce((s, r) => s + r.attempts, 0);
    const totalConnected = coachingRows.reduce((s, r) => s + r.connected, 0);
    const totalStale = coachingRows.reduce((s, r) => s + r.staleCount, 0);
    const totalCallsToday = coachingRows.reduce((s, r) => s + r.callsToday, 0);
    const activeReps = coachingRows.filter((r) => r.exec.toLowerCase() !== 'unassigned').length;
    return {
      activeReps,
      totalCallsToday,
      teamConnectPct: totalAttempts > 0 ? Math.round((totalConnected / totalAttempts) * 100) : 0,
      totalConnected,
      totalAttempts,
      totalStale,
    };
  }, [coachingRows]);

  const selectedRep = useMemo(
    () => (selectedRepName ? coachingRows.find((r) => r.exec === selectedRepName) || null : null),
    [selectedRepName, coachingRows],
  );

  const lostAutopsy = useMemo(
    () => computeStructuredLostReasons(filteredLeads),
    [filteredLeads],
  );

  const selectedLostGroup = useMemo(
    () => (selectedLostCode ? lostAutopsy.rows.find((r) => r.code === selectedLostCode) || null : null),
    [selectedLostCode, lostAutopsy.rows],
  );

  const territoryIntel = useMemo(
    () =>
      computeTerritoryAndProductIntel({
        leads: filteredLeads,
        sampleDispatches,
        rateApprovals,
      }),
    [filteredLeads, sampleDispatches, rateApprovals],
  );

  const smartInsights = useMemo(
    () =>
      buildSmartAnalyticsInsights({
        allLeadsUnfiltered: leads,
        velocity: velocityStats,
        forecast,
        lost: lostAutopsy,
        includeBulkCsv,
      }),
    [leads, velocityStats, forecast, lostAutopsy, includeBulkCsv],
  );

  const handleSaveSpend = async (source: LeadSource) => {
    const key = `${selectedMonthKey}:${source}`;
    const raw = spendDrafts[key];
    if (raw === undefined) return;
    const amount = Math.max(0, Number(raw) || 0);
    await upsertChannelSpend(selectedMonthKey, source, amount);
    setSpendDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    addToast(`Saved ${source} spend (${formatINR(amount)}) for ${selectedMonthKey}`, 'success');
  };

  const handleExportSummaryCsv = () => {
    if (!isSuperAdmin) return;
    const lines: string[] = [
      ['Channel', 'Leads', 'Qualified', 'Qual %', 'Sampled', 'Proformas', 'Converted', 'Spend INR', 'CPL', 'CPQL', 'CAC', 'Pipeline Value INR', 'ROI x'].join(','),
      ...visibleChannelRows.map((r) =>
        [
          `"${r.source}"`,
          r.leads,
          r.qualified,
          r.qualPct,
          r.sampled,
          r.withProforma,
          r.convertedCount,
          r.spend,
          r.cpl,
          r.cpql,
          r.cac,
          r.pipelineValue,
          r.roiMultiple,
        ].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `madrosc-acquisition-channel-roi-${selectedMonthKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    addToast('Channel ROI summary exported.', 'success');
  };

  const activeFilterCount =
    (dateRange !== 'all' ? 1 : 0) +
    (execFilter !== 'ALL' ? 1 : 0) +
    (sourceFilter !== 'ALL' ? 1 : 0) +
    (!includeBulkCsv ? 1 : 0);

  return (
    <div className="space-y-4 pb-16 w-full max-w-full min-w-0">
      {/* Executive Pine-Emerald Hero Header */}
      <div className="rounded-2xl border border-[#1E5C5E] bg-gradient-to-r from-[#0B2829] via-[#0F3A3C] to-[#134B4E] px-5 py-4 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                Acquisition Analytics
              </h1>
              <span className="rounded-full bg-white/15 border border-white/20 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-emerald-200 tabular-nums">
                {filteredLeads.length} leads in scope
              </span>
            </div>
            <p className="text-xs sm:text-[13px] text-emerald-100/80 mt-0.5">
              Executive revenue intelligence: true funnel velocity, channel CAC &amp; ROI, proforma-backed forecast, territory demand &amp; team coaching
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isSuperAdmin && (
              <button
                type="button"
                onClick={handleExportSummaryCsv}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/20 px-3 text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="size-3.5" />
                Export Summary
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/leads/pipeline')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white text-[#0B2829] hover:bg-emerald-50 px-3 text-xs font-bold shadow-xs cursor-pointer"
            >
              Open Pipeline Hub →
            </button>
          </div>
        </div>

        {/* Global Analytics Filter Strip */}
        <div className="mt-3.5 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {/* Date Range Pills */}
            <div className="inline-flex rounded-lg bg-black/20 p-0.5 border border-white/10">
              {(
                [
                  { id: '7d', label: '7D' },
                  { id: '30d', label: '30D' },
                  { id: '90d', label: '90D' },
                  { id: 'all', label: 'All' },
                ] as { id: DateRangePreset; label: string }[]
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setDateRange(r.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    dateRange === r.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-emerald-100/80 hover:text-white'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by executive"
              value={execFilter}
              onChange={(e) => setExecFilter(e.target.value)}
              className="h-7 rounded-lg border border-white/20 bg-white/10 px-2.5 text-[11px] font-semibold text-white focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="text-slate-900 bg-white">All Executives</option>
              {execOptions.map((ex) => (
                <option key={ex} value={ex} className="text-slate-900 bg-white">{ex}</option>
              ))}
            </select>

            <select
              aria-label="Filter by lead source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="h-7 rounded-lg border border-white/20 bg-white/10 px-2.5 text-[11px] font-semibold text-white focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="text-slate-900 bg-white">All Sources</option>
              {availableSources.map((src) => (
                <option key={src} value={src} className="text-slate-900 bg-white">{src}</option>
              ))}
            </select>

            <label className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2.5 text-[11px] font-semibold text-emerald-50 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeBulkCsv}
                onChange={(e) => setIncludeBulkCsv(e.target.checked)}
                className="size-3 accent-emerald-400"
              />
              Include Bulk CSV
            </label>
          </div>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setDateRange('all');
                setExecFilter('ALL');
                setSourceFilter('ALL');
                setIncludeBulkCsv(true);
              }}
              className="text-[11px] font-semibold text-emerald-200 hover:text-white underline cursor-pointer"
            >
              Reset filters ({activeFilterCount})
            </button>
          )}
        </div>
      </div>

      {/* Smart Auto-Insights Strip */}
      {smartInsights.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {smartInsights.map((ins, i) => (
            <div
              key={i}
              className={`rounded-xl border px-3.5 py-2.5 text-[11.5px] font-medium flex items-start gap-2 leading-snug ${INSIGHT_TONE_CLS[ins.tone]}`}
            >
              <Sparkles className="size-3.5 shrink-0 mt-0.5 opacity-80" />
              <span>{ins.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* 5-Tab Pine-Emerald Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-1.5 shadow-xs">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0F6B54] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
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
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F6B54]" />
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                15-Min SLA Compliance
              </p>
              <p className={`mt-1.5 text-2xl font-bold tabular-nums ${velocityStats.slaCompliancePct >= 70 ? 'text-emerald-700 dark:text-emerald-400' : velocityStats.slaCompliancePct >= 35 ? 'text-amber-600' : 'text-rose-600'}`}>
                {velocityStats.slaCompliancePct}%
              </p>
              <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                Inbound: <strong>{velocityStats.inboundSlaPct}%</strong> ({velocityStats.inboundContactedCount} called)
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-sky-600" />
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                True Median Speed-to-Lead
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatMinutesHuman(velocityStats.medianSpeedMins)}
              </p>
              <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                P90: {formatMinutesHuman(velocityStats.p90SpeedMins)} · Mean: {formatMinutesHuman(velocityStats.meanSpeedMins)}
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600" />
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Avg Days to Onboard
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {velocityStats.avgCycleDays > 0 ? `${velocityStats.avgCycleDays}d` : '—'}
              </p>
              <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                Avg active lead age: {velocityStats.avgActiveAgeDays}d
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600" />
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Qualification Rate
              </p>
              <p className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {velocityStats.qualifiedPlusPct}%
              </p>
              <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                Closed win rate: {velocityStats.winRatePct}%
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs col-span-2 lg:col-span-1">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-amber-500" />
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Active Pipeline
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatLakhs(forecast.totalRaw)}
              </p>
              <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                {forecast.proformaCount} proforma(s) backed
              </p>
            </div>
          </div>

          {/* Visual Stepped Conversion Funnel + Stage Bar Chart */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Stage-by-Stage Conversion Funnel
                </h2>
                <span className="text-[11px] text-slate-400">Step conversion %</span>
              </div>
              <div className="space-y-2.5">
                {funnelSteps.map((s, idx) => {
                  const maxReached = Math.max(1, funnelSteps[0]?.reachedCount || 1);
                  const widthPct = Math.max(s.reachedCount > 0 ? 6 : 0, Math.round((s.reachedCount / maxReached) * 100));
                  return (
                    <button
                      key={s.stage}
                      type="button"
                      onClick={() => navigate('/leads/pipeline')}
                      className="w-full text-left group cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-800 dark:text-slate-100 group-hover:text-[#0F6B54] transition-colors flex items-center gap-1.5">
                          <span>{s.shortStage}</span>
                          {s.staleCount > 0 && (
                            <span className="rounded bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0 text-[9.5px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                              {s.staleCount} stale
                            </span>
                          )}
                        </span>
                        <span className="tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                          <strong className="text-slate-900 dark:text-white">{s.count}</strong> current · {formatLakhs(s.value)}
                          {idx > 0 && (
                            <span className="ml-2 rounded bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F6B54] dark:text-emerald-300">
                              {s.stepConvPct}% conv
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="h-3.5 w-full rounded-md bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-md transition-all"
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor:
                              s.stage === 'Converted' ? '#10b981' : `rgba(15, 107, 84, ${0.42 + idx * 0.1})`,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-5 shadow-xs space-y-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="size-4 text-[#0F6B54]" />
                Current Stage Distribution
              </h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="shortStage" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <Tooltip
                      cursor={{ fill: 'rgba(15, 107, 84, 0.08)' }}
                      contentStyle={{
                        backgroundColor: 'var(--popover)',
                        borderColor: 'var(--border)',
                        borderRadius: '0.6rem',
                        fontSize: '12px',
                      }}
                      formatter={(val: any, _name: any, item: any) => [
                        `${val} leads (${formatLakhs(item?.payload?.value || 0)})`,
                        'Stage',
                      ]}
                    />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                      {barData.map((entry) => (
                        <Cell
                          key={entry.stage}
                          fill={
                            entry.stage === 'Converted'
                              ? '#10b981'
                              : entry.stage === 'Lost'
                                ? '#64748b'
                                : entry.stage === 'Monopoly Reserved'
                                  ? '#0D9488'
                                  : '#0F6B54'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Weekly Trend + Lead Aging Bottlenecks */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Weekly Lead Intake vs. Contacted (Last 8 Weeks)
              </h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={weeklyTrend} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--popover)',
                        borderColor: 'var(--border)',
                        borderRadius: '0.6rem',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Area type="monotone" dataKey="intake" name="New Leads" stroke="#0F6B54" fill="#0F6B54" fillOpacity={0.18} strokeWidth={2} />
                    <Area type="monotone" dataKey="contacted" name="Contacted" stroke="#0284c7" fill="#0284c7" fillOpacity={0.12} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="size-4 text-amber-500" />
                Active Lead Aging Distribution
              </h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={agingBuckets} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <Tooltip
                      cursor={{ fill: 'rgba(245, 158, 11, 0.08)' }}
                      contentStyle={{
                        backgroundColor: 'var(--popover)',
                        borderColor: 'var(--border)',
                        borderRadius: '0.6rem',
                        fontSize: '12px',
                      }}
                      formatter={(val: any, _n: any, item: any) => [
                        `${val} active leads (${formatLakhs(item?.payload?.value || 0)})`,
                        'Age Bucket',
                      ]}
                    />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                      {agingBuckets.map((b, i) => (
                        <Cell
                          key={b.label}
                          fill={i <= 1 ? '#10b981' : i === 2 ? '#f59e0b' : '#e11d48'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CHANNEL ROI & CAC */}
      {activeTab === 'channel_roi' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Spend ({selectedMonthKey})
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
                {formatINR(channelTotals.totalSpend)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Blended CPL / CPQL
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
                {channelTotals.blendedCpl > 0 ? formatINR(channelTotals.blendedCpl) : '—'}
                <span className="ml-1.5 text-xs font-medium text-slate-400">
                  / {channelTotals.blendedCpql > 0 ? formatINR(channelTotals.blendedCpql) : '—'}
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Total Pipeline Value
              </p>
              <p className="mt-1 text-2xl font-bold text-[#0F6B54] dark:text-emerald-400 tabular-nums">
                {formatLakhs(channelTotals.totalPipeline)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Top Lead Channel
              </p>
              <p className="mt-1 text-xl font-bold text-foreground truncate">
                {channelTotals.topSource}
              </p>
              <p className="text-[10.5px] text-slate-400 tabular-nums">
                {channelTotals.activeChannels} active channel(s)
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  Channel Ad Spend, CPL, CAC &amp; Revenue Attribution
                </h2>
                <p className="text-xs text-muted-foreground">
                  Month-accurate spend tracking — edit inline and click Save to recalculate CPL, CPQL &amp; ROI
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <button
                    type="button"
                    aria-label="Previous month"
                    onClick={() => setSelectedMonthKey((m) => shiftMonthKey(m, -1))}
                    className="p-1.5 hover:bg-slate-200/70 dark:hover:bg-slate-700 rounded-l-lg cursor-pointer"
                  >
                    <ChevronLeft className="size-3.5" />
                  </button>
                  <span className="px-2.5 font-mono text-[11px] font-bold tabular-nums">
                    {selectedMonthKey}
                  </span>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() => setSelectedMonthKey((m) => shiftMonthKey(m, 1))}
                    className="p-1.5 hover:bg-slate-200/70 dark:hover:bg-slate-700 rounded-r-lg cursor-pointer"
                  >
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>

                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hideEmptyChannels}
                    onChange={(e) => setHideEmptyChannels(e.target.checked)}
                    className="size-3 accent-[#0F6B54]"
                  />
                  Hide 0-lead channels
                </label>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#EBF2FC] dark:bg-slate-800/95 text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700 text-[10.5px] uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-2.5">Channel</th>
                    <th className="px-3 py-2.5 text-right">Leads</th>
                    <th className="px-3 py-2.5 text-right">Qual %</th>
                    <th className="px-3 py-2.5 text-right">Sampled</th>
                    <th className="px-3 py-2.5 text-right">Proformas</th>
                    <th className="px-3 py-2.5 text-right">Conv.</th>
                    <th className="px-3 py-2.5 text-right">Spend (₹)</th>
                    <th className="px-3 py-2.5 text-right">CPL</th>
                    <th className="px-3 py-2.5 text-right">CAC</th>
                    <th className="px-3 py-2.5 text-right">Pipeline ₹</th>
                    <th className="px-4 py-2.5 text-right">ROI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleChannelRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-8 text-center text-muted-foreground">
                        No active channels in this filter. Uncheck &ldquo;Hide 0-lead channels&rdquo; to enter spend.
                      </td>
                    </tr>
                  ) : (
                    visibleChannelRows.map((r) => {
                      const draftKey = `${selectedMonthKey}:${r.source}`;
                      const draftVal = spendDrafts[draftKey];
                      const isDirty = draftVal !== undefined && Number(draftVal) !== r.spend;
                      return (
                        <tr key={r.source} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35">
                          <td className="px-4 py-2.5 font-bold text-foreground whitespace-nowrap">{r.source}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{r.leads}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.qualPct}%</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.sampled}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.withProforma}</td>
                          <td className="px-3 py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {r.convertedCount}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                step={1000}
                                value={draftVal ?? String(r.spend)}
                                onChange={(e) =>
                                  setSpendDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                                }
                                className="w-24 rounded-md border border-slate-200 dark:border-slate-700 bg-background px-2 py-1 text-right font-mono text-xs text-foreground focus:border-[#0F6B54] focus:outline-none"
                              />
                              {isDirty && (
                                <button
                                  type="button"
                                  onClick={() => void handleSaveSpend(r.source)}
                                  className="rounded-md bg-[#0F6B54] px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                >
                                  Save
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {r.cpl > 0 ? formatINR(r.cpl) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {r.cac > 0 ? formatINR(r.cac) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-foreground tabular-nums">
                            {formatLakhs(r.pipelineValue)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-[#0F6B54] dark:text-emerald-400 tabular-nums">
                            {r.roiMultiple > 0 ? `${r.roiMultiple}x` : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-5 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-foreground">Pipeline Value vs. Ad Spend by Channel</h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={visibleChannelRows} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="source" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis tickFormatter={formatCompactInrAxis} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip
                    cursor={{ fill: 'rgba(15, 107, 84, 0.06)' }}
                    contentStyle={{
                      backgroundColor: 'var(--popover)',
                      borderColor: 'var(--border)',
                      borderRadius: '0.6rem',
                      fontSize: '12px',
                    }}
                    formatter={(val: any) => formatINR(Number(val) || 0)}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="pipelineValue" name="Pipeline Est. Value" fill="#0F6B54" radius={[5, 5, 0, 0]} maxBarSize={52} />
                  <Bar dataKey="spend" name="Channel Ad Spend" fill="#f59e0b" radius={[5, 5, 0, 0]} maxBarSize={52} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: WEIGHTED FORECAST */}
      {activeTab === 'forecast' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-slate-500" />
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Conservative (Proforma-Backed)
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-foreground tabular-nums">
                {formatLakhs(forecast.conservative)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                {forecast.proformaCount} real proforma(s) ({formatLakhs(forecast.proformaTotalValue)})
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F6B54]" />
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#0F6B54] dark:text-emerald-400">
                Expected Weighted Forecast
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-[#0F6B54] dark:text-emerald-400 tabular-nums">
                {formatLakhs(forecast.totalWeighted)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Stage-probability weighted opening revenue
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-sky-600" />
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Upside (Gross Active + Won)
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-foreground tabular-nums">
                {formatLakhs(forecast.upside)}
              </p>
              <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium tabular-nums">
                {forecast.staleNegotiationCount > 0
                  ? `${forecast.staleNegotiationCount} stale >14d (${formatLakhs(forecast.staleNegotiationValue)})`
                  : 'Zero stale negotiation risk'}
              </p>
            </div>
          </div>

          {/* Monthly Target Attainment (when targets configured) */}
          {forecast.monthlyTargetRev > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-foreground">
                  Monthly Target Attainment ({selectedMonthKey})
                </span>
                <span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                  Actual {formatLakhs(forecast.actualConvRev)} / Target {formatLakhs(forecast.monthlyTargetRev)}{' '}
                  ({Math.round((forecast.actualConvRev / forecast.monthlyTargetRev) * 100)}%)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0F6B54]"
                  style={{ width: `${Math.min(100, Math.round((forecast.actualConvRev / forecast.monthlyTargetRev) * 100))}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#EBF2FC] dark:bg-slate-800/95 text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700 text-[10.5px] uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-2.5">Pipeline Stage</th>
                    <th className="px-3 py-2.5 text-right">Leads</th>
                    <th className="px-3 py-2.5 text-right">Prob %</th>
                    <th className="px-3 py-2.5 text-right">Gross ₹</th>
                    <th className="px-3 py-2.5 text-right">Weighted ₹</th>
                    <th className="px-4 py-2.5 text-right">Stale 14d+</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {forecast.stageRows.map((r) => (
                    <tr key={r.stage} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35">
                      <td className="px-4 py-2.5 font-bold text-foreground">{r.shortStage}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{r.count}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.probPct}%</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatLakhs(r.rawVal)}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-[#0F6B54] dark:text-emerald-400 tabular-nums">
                        {formatLakhs(r.weightedVal)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {r.staleCount > 0 ? (
                          <span className="rounded bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            {r.staleCount}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-foreground">Gross vs. Weighted Revenue by Stage</h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={forecast.stageRows} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="shortStage" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <YAxis tickFormatter={formatCompactInrAxis} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <Tooltip
                      cursor={{ fill: 'rgba(15, 107, 84, 0.06)' }}
                      contentStyle={{
                        backgroundColor: 'var(--popover)',
                        borderColor: 'var(--border)',
                        borderRadius: '0.6rem',
                        fontSize: '12px',
                      }}
                      formatter={(val: any) => formatINR(Number(val) || 0)}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="rawVal" name="Gross Pipeline" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="weightedVal" name="Weighted Forecast" fill="#0F6B54" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: TERRITORY & PRODUCTS (NEW PCD Pharma Intelligence!) */}
      {activeTab === 'territory' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Package className="size-3.5 text-[#0F6B54]" /> Sample Kits Sent
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{territoryIntel.samples.total}</p>
              <p className="text-[10.5px] text-slate-400 tabular-nums">
                {territoryIntel.samples.delivered} delivered · {territoryIntel.samples.convRatePct}% won
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <FlaskConical className="size-3.5 text-amber-500" /> Rate Approvals
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{territoryIntel.approvals.total}</p>
              <p className="text-[10.5px] text-slate-400 tabular-nums">
                {territoryIntel.approvals.pending} pending · {territoryIntel.approvals.approved} approved
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <FileSpreadsheet className="size-3.5 text-sky-600" /> Growth Proformas
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{forecast.proformaCount}</p>
              <p className="text-[10.5px] text-slate-400 tabular-nums">
                {formatLakhs(forecast.proformaTotalValue)} total
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 shadow-xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <MapPin className="size-3.5 text-indigo-500" /> Active States
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{territoryIntel.topStates.length}</p>
              <button
                type="button"
                onClick={() => navigate('/leads/territory')}
                className="text-[10.5px] font-semibold text-[#0F6B54] dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Open Territory Radar →
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-foreground">Top States by Lead Demand &amp; Pipeline</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#EBF2FC] dark:bg-slate-800/95 text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700 text-[10.5px] uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-2.5">State</th>
                      <th className="px-3 py-2.5 text-right">Leads</th>
                      <th className="px-3 py-2.5 text-right">Active</th>
                      <th className="px-3 py-2.5 text-right">Monopoly</th>
                      <th className="px-3 py-2.5 text-right">Won</th>
                      <th className="px-3 py-2.5 text-right">Pipeline ₹</th>
                      <th className="px-4 py-2.5">Top Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {territoryIntel.topStates.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No state demand data in this filter.</td>
                      </tr>
                    ) : (
                      territoryIntel.topStates.map((st) => (
                        <tr key={st.state} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35">
                          <td className="px-4 py-2.5 font-bold text-foreground">{st.state}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{st.total}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{st.active}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{st.monopoly}</td>
                          <td className="px-3 py-2.5 text-right font-bold text-emerald-600 tabular-nums">{st.converted}</td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">{formatLakhs(st.value)}</td>
                          <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{st.topSource}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-foreground">Top Demanded Molecules</h3>
              </div>
              <div className="p-4 space-y-2">
                {territoryIntel.topMolecules.length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    Capture demanded salts/brands in Call Mode to see product demand trends here.
                  </p>
                ) : (
                  territoryIntel.topMolecules.map((m) => {
                    const maxCount = Math.max(1, territoryIntel.topMolecules[0]?.count || 1);
                    return (
                      <div key={m.name} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground truncate">{m.name}</span>
                          <span className="font-mono text-[11px] font-bold text-[#0F6B54] dark:text-emerald-400 tabular-nums">
                            {m.count} lead{m.count === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0F6B54]"
                            style={{ width: `${Math.round((m.count / maxCount) * 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: TEAM COACHING & LOST VAULT — Top MNC-Grade Intelligence */}
      {activeTab === 'coaching' && (
        <div className="space-y-4">
          {/* 5-Card Coaching & Dead Vault KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F6B54]" />
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Users className="size-3 text-[#0F6B54]" /> Active Reps
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{coachingSummary.activeReps}</p>
              <p className="text-[10.5px] text-slate-400 tabular-nums">{coachingSummary.totalCallsToday} call(s) today IST</p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-sky-600" />
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Team Connect %</p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{coachingSummary.teamConnectPct}%</p>
              <p className="text-[10.5px] text-slate-400 tabular-nums">
                {coachingSummary.totalConnected}/{coachingSummary.totalAttempts} calls connected
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600" />
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Team SLA ≤15m</p>
              <p className={`mt-1 text-2xl font-bold tabular-nums ${velocityStats.slaCompliancePct >= 60 ? 'text-emerald-600' : velocityStats.slaCompliancePct >= 30 ? 'text-amber-600' : 'text-rose-600'}`}>
                {velocityStats.slaCompliancePct}%
              </p>
              <p className="text-[10.5px] text-slate-400 tabular-nums">
                Inbound: {velocityStats.inboundSlaPct}%
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-amber-500" />
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Stale Leads 7d+</p>
              <p className={`mt-1 text-2xl font-bold tabular-nums ${coachingSummary.totalStale > 0 ? 'text-amber-600' : 'text-foreground'}`}>
                {coachingSummary.totalStale}
              </p>
              <p className="text-[10.5px] text-slate-400">Untouched active accounts</p>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs col-span-2 lg:col-span-1">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-rose-600" />
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Lost Value (Dead)</p>
              <p className="mt-1 text-2xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                {formatLakhs(lostAutopsy.totalLostValue)}
              </p>
              <p className="text-[10.5px] text-slate-400 tabular-nums">
                {lostAutopsy.recoverableCount} recoverable ({formatLakhs(lostAutopsy.recoverableValue)})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* Executive Coaching Scorecard */}
            <section className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
              <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-foreground">
                    Inside-Sales Executive Coaching Scorecard
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    Click any rep row to inspect coaching plan, stale leads &amp; top lost reasons
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 text-[10.5px]">
                  <ArrowUpDown className="size-3 text-slate-400" />
                  {(
                    [
                      { id: 'won', label: 'Won' },
                      { id: 'connect', label: 'Connect%' },
                      { id: 'sla', label: 'SLA%' },
                      { id: 'leads', label: 'Leads' },
                      { id: 'stale', label: 'Stale' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setCoachSortKey(s.id)}
                      className={`rounded-md px-2 py-0.5 font-semibold cursor-pointer ${
                        coachSortKey === s.id
                          ? 'bg-[#0F6B54] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#EBF2FC] dark:bg-slate-800/95 text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700 text-[10px] uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-2.5">Executive</th>
                      <th className="px-2 py-2.5 text-right">Leads</th>
                      <th className="px-2 py-2.5 text-right">Dials/Ld</th>
                      <th className="px-2.5 py-2.5">Connect %</th>
                      <th className="px-2.5 py-2.5">SLA ≤15m</th>
                      <th className="px-2 py-2.5 text-right">PI / Kit</th>
                      <th className="px-2 py-2.5 text-right">Stale</th>
                      <th className="px-2 py-2.5 text-right">Won</th>
                      <th className="px-3 py-2.5">Signal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sortedCoachingRows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">
                          No executive lead activity found in this filter range.
                        </td>
                      </tr>
                    ) : (
                      sortedCoachingRows.map((r) => {
                        const connBar = r.connectRate >= 50 ? 'bg-emerald-500' : r.connectRate >= 25 ? 'bg-amber-500' : 'bg-rose-500';
                        const slaBar = r.slaPct >= 60 ? 'bg-emerald-500' : r.slaPct >= 30 ? 'bg-amber-500' : 'bg-rose-500';
                        return (
                          <tr
                            key={r.exec}
                            onClick={() => setSelectedRepName(r.exec)}
                            className="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#0F6B54]/12 text-[10.5px] font-bold text-[#0F6B54] dark:text-emerald-300">
                                  {r.exec.slice(0, 2).toUpperCase()}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-bold text-foreground truncate">{r.exec}</p>
                                  <p className="text-[10px] text-slate-400 tabular-nums">
                                    {r.callsToday} today · Speed {formatMinutesHuman(r.medianSpeedMins)}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums">
                              <span className="font-semibold text-foreground">{r.assigned}</span>
                              <p className="text-[9.5px] text-slate-400">{r.qualPlusPct}% Q+</p>
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {r.avgAttemptsPerLead}x
                            </td>
                            <td className="px-2.5 py-2.5 min-w-[92px]">
                              <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums">
                                <span className="font-bold text-foreground">{r.connectRate}%</span>
                                <span className="text-slate-400">{r.connected}/{r.attempts}</span>
                              </div>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div className={`h-full rounded-full ${connBar}`} style={{ width: `${Math.min(100, r.connectRate)}%` }} />
                              </div>
                            </td>
                            <td className="px-2.5 py-2.5 min-w-[82px]">
                              <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums">
                                <span className="font-bold text-foreground">{r.slaPct}%</span>
                              </div>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div className={`h-full rounded-full ${slaBar}`} style={{ width: `${Math.min(100, r.slaPct)}%` }} />
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                              {r.proformaCount} / {r.samplesSent}
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums">
                              {r.staleCount > 0 ? (
                                <span className="font-bold text-amber-600">{r.staleCount}</span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className="px-2 py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                              {r.convertedCount}
                              {r.convertedVal > 0 && <p className="text-[9.5px] font-mono font-semibold">{formatLakhs(r.convertedVal)}</p>}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-block rounded-full border px-2 py-0.5 text-[9.5px] font-bold whitespace-nowrap ${SIGNAL_BADGE_CLS[r.signal] || SIGNAL_BADGE_CLS.Active}`}>
                                {r.signal}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Lost & Dead Deal Autopsy + Donut Chart */}
            <section className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
              <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="size-4 text-rose-500" />
                  <div>
                    <h2 className="text-sm font-bold text-foreground">Lost &amp; Dead Deal Autopsy</h2>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      Click any reason bar to inspect or recover lost leads
                    </p>
                  </div>
                </div>
                {lostAutopsy.contactWastePct > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                    <AlertTriangle className="size-3" />
                    {lostAutopsy.contactWastePct}% bad #
                  </span>
                )}
              </div>

              <div className="p-4 space-y-4">
                {lostAutopsy.legacyCount > 0 && (
                  <div className="rounded-lg border border-amber-300/70 dark:border-amber-800 bg-[#FEF3C7] dark:bg-amber-950/40 px-3 py-2 text-[11px] text-[#78350F] dark:text-amber-200 flex items-center justify-between gap-2">
                    <span>
                      <strong>{lostAutopsy.legacyCount}</strong> legacy lost lead(s) lack a structured Dead Reason (&ldquo;Other&rdquo;).
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(isSuperAdmin ? '/leads/intelligence' : '/leads/pipeline')}
                      className="shrink-0 font-bold underline cursor-pointer"
                    >
                      Classify →
                    </button>
                  </div>
                )}

                {lostAutopsy.byCategory.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-[150px_1fr] items-center gap-3">
                    <div className="h-[140px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={lostAutopsy.byCategory}
                            dataKey="count"
                            nameKey="name"
                            innerRadius={38}
                            outerRadius={60}
                            paddingAngle={2}
                          >
                            {lostAutopsy.byCategory.map((cat, idx) => {
                              const palette = ['#e11d48', '#f59e0b', '#0F6B54', '#6366f1', '#64748b'];
                              return <Cell key={cat.name} fill={cat.isWaste ? '#e11d48' : palette[idx % palette.length]} />;
                            })}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              backgroundColor: 'var(--popover)',
                              borderColor: 'var(--border)',
                              borderRadius: '0.5rem',
                              fontSize: '11px',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-1.5 text-[11px]">
                      {lostAutopsy.byCategory.map((cat, idx) => {
                        const palette = ['#e11d48', '#f59e0b', '#0F6B54', '#6366f1', '#64748b'];
                        const color = cat.isWaste ? '#e11d48' : palette[idx % palette.length];
                        return (
                          <div key={cat.name} className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 truncate text-slate-700 dark:text-slate-200 font-medium">
                              <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                              {cat.name}
                            </span>
                            <span className="tabular-nums font-bold text-foreground shrink-0">
                              {cat.count} <span className="font-mono font-normal text-slate-400">({formatLakhs(cat.value)})</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {lostAutopsy.rows.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No lost leads in this filter range.
                    </p>
                  ) : (
                    lostAutopsy.rows.map((r) => (
                      <button
                        key={r.code}
                        type="button"
                        onClick={() => setSelectedLostCode(r.code)}
                        className="w-full text-left space-y-1 text-xs group cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-semibold text-foreground group-hover:text-[#0F6B54] transition-colors">
                              {r.label}
                            </span>
                            <span className="ml-1.5 text-[10px] text-slate-400">({r.category})</span>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <strong className="text-foreground">{r.count}</strong>
                            <span className="ml-1 text-[10.5px] text-slate-500">({r.sharePct}%)</span>
                            <span className="ml-1.5 font-mono text-[10.5px] text-slate-400">
                              {formatLakhs(r.lostValue)}
                            </span>
                          </div>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.max(4, r.sharePct)}%`,
                              backgroundColor: r.isContactWaste ? '#e11d48' : '#64748b',
                            }}
                          />
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Source Quality & Lead Waste Breakdown */}
          {lostAutopsy.bySourceWaste.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
              <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-foreground">Source Quality &amp; Dead-Lead Waste Audit</h3>
                  <p className="text-[11px] text-muted-foreground">
                    Spot which ad/import channels burn executive calling hours on invalid numbers vs. real buyers
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#EBF2FC] dark:bg-slate-800/95 text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700 text-[10.5px] uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-2.5">Source Channel</th>
                      <th className="px-3 py-2.5 text-right">Total Leads</th>
                      <th className="px-3 py-2.5 text-right">Won</th>
                      <th className="px-3 py-2.5 text-right">Win %</th>
                      <th className="px-3 py-2.5 text-right">Lost</th>
                      <th className="px-3 py-2.5 text-right">Lost %</th>
                      <th className="px-3 py-2.5 text-right">Bad / Wrong #</th>
                      <th className="px-4 py-2.5 text-right">Commercial Loss</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {lostAutopsy.bySourceWaste.map((s) => (
                      <tr key={s.source} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35">
                        <td className="px-4 py-2.5 font-bold text-foreground">{s.source}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{s.total}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-emerald-600 tabular-nums">{s.won}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">{s.winPct}%</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{s.lost}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">{s.lostPct}%</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {s.badNumbers > 0 ? (
                            <span className="rounded bg-rose-100 dark:bg-rose-950/60 px-1.5 py-0.5 text-[10.5px] font-bold text-rose-700 dark:text-rose-300">
                              {s.badNumbers} ({s.badNumberPct}%)
                            </span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">{s.commercialLoss}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Executive Coaching Dossier Drawer */}
      {selectedRep && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[130] flex justify-end">
          <div className="fixed inset-0 bg-slate-950/30 backdrop-blur-[1px]" onClick={() => setSelectedRepName(null)} />
          <aside className="relative z-10 h-full w-full max-w-[420px] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
            <div className="bg-gradient-to-r from-[#0B2829] to-[#134B4E] text-white p-4 flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                  Executive Coaching Dossier
                </p>
                <h3 className="text-base font-bold mt-0.5">{selectedRep.exec}</h3>
                <p className="text-[11px] text-emerald-100/80 mt-0.5">
                  Top Source: <strong>{selectedRep.topSource}</strong> · Top Lost: <strong>{selectedRep.topLostReason}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setSelectedRepName(null)} className="rounded p-1 hover:bg-white/15 cursor-pointer">
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div className="rounded-lg border border-amber-300/70 dark:border-amber-700 bg-[#FEF3C7] dark:bg-amber-950/40 p-3 text-[#78350F] dark:text-amber-200">
                <p className="text-[10px] font-bold uppercase tracking-wider mb-0.5">Recommended Coaching Action</p>
                <p className="font-medium leading-snug">{selectedRep.coachingTip}</p>
              </div>

              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 text-center">
                  <p className="text-[10px] text-slate-400 uppercase font-bold">Connect</p>
                  <p className="text-lg font-bold text-foreground">{selectedRep.connectRate}%</p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 text-center">
                  <p className="text-[10px] text-slate-400 uppercase font-bold">SLA ≤15m</p>
                  <p className="text-lg font-bold text-foreground">{selectedRep.slaPct}%</p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 text-center">
                  <p className="text-[10px] text-slate-400 uppercase font-bold">Dials/Lead</p>
                  <p className="text-lg font-bold text-foreground">{selectedRep.avgAttemptsPerLead}x</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-foreground">Top Stale Leads (7d+ Untouched)</h4>
                  <span className="text-[10.5px] font-semibold text-amber-600 tabular-nums">{selectedRep.staleCount} total</span>
                </div>
                {selectedRep.staleLeads.length === 0 ? (
                  <p className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 p-3 text-emerald-700 dark:text-emerald-300">
                    Zero stale leads — great follow-up discipline!
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                    {selectedRep.staleLeads.map((sl) => (
                      <div key={sl.id} className="p-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">{sl.firmName}</p>
                          <p className="text-[10.5px] text-slate-400 tabular-nums">
                            {sl.stage} · Ready {sl.readinessScore} · {formatLakhs(sl.value)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRepName(null);
                            navigate(`/leads/call-mode?leadId=${sl.id}`);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 rounded-md bg-[#0F6B54] hover:bg-[#0D5B47] px-2 py-1 text-[10.5px] font-bold text-white cursor-pointer"
                        >
                          <Phone className="size-2.5" /> Dial
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="border-t border-slate-200 dark:border-slate-800 p-3 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedRepName(null);
                  navigate('/leads/activity');
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] py-2 text-xs font-bold text-white cursor-pointer"
              >
                <ExternalLink className="size-3.5" /> Open Activity Monitor
              </button>
            </div>
          </aside>
        </div>,
        document.body,
      )}

      {/* Lost Reason Leads Inspector Drawer */}
      {selectedLostGroup && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[130] flex justify-end">
          <div className="fixed inset-0 bg-slate-950/30 backdrop-blur-[1px]" onClick={() => setSelectedLostCode(null)} />
          <aside className="relative z-10 h-full w-full max-w-[420px] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
            <div className="border-b border-slate-200 dark:border-slate-800 p-4 flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
                  {selectedLostGroup.category} · {selectedLostGroup.sharePct}% of Lost
                </p>
                <h3 className="text-sm font-bold text-foreground mt-0.5">{selectedLostGroup.label}</h3>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {selectedLostGroup.count} lead(s) · {formatINR(selectedLostGroup.lostValue)} lost value
                </p>
              </div>
              <button type="button" onClick={() => setSelectedLostCode(null)} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 p-2 text-xs">
              {selectedLostGroup.leads.map((ll) => (
                <div key={ll.id} className="p-2.5 flex items-start justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg">
                  <div className="min-w-0">
                    <p className="font-bold text-foreground truncate">{ll.firmName}</p>
                    <p className="text-[10.5px] text-slate-500 tabular-nums">
                      {ll.phone || '—'} · {ll.source} · {ll.assignedTo}
                    </p>
                    {ll.note && <p className="text-[10.5px] text-slate-400 mt-0.5 line-clamp-2">{ll.note}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLostCode(null);
                      navigate(`/leads/call-mode?leadId=${ll.id}`);
                    }}
                    className="shrink-0 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Inspect
                  </button>
                </div>
              ))}
            </div>
          </aside>
        </div>,
        document.body,
      )}
    </div>
  );
};

export default AcquisitionAnalyticsPage;
