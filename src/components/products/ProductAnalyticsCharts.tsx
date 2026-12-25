import React, { useMemo, useState } from 'react';
import { Product } from '../../types';
import { ProductMetrics } from '../../utils/productAnalytics';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  ZAxis,
  Cell,
  ReferenceLine,
  LabelList,
} from 'recharts';
import { TrendingUp, AlertTriangle, BarChart2 } from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';

export type ProfitabilityQuadrant = 'star' | 'builder' | 'cow' | 'review';

export function getProductQuadrant(
  monthlySale: number,
  marginPct: number,
  volumeThreshold: number,
  marginThreshold: number,
): ProfitabilityQuadrant {
  const isHighVol = monthlySale >= volumeThreshold;
  const isHighMargin = marginPct >= marginThreshold;
  if (isHighVol && isHighMargin) return 'star';
  if (!isHighVol && isHighMargin) return 'builder';
  if (isHighVol && !isHighMargin) return 'cow';
  return 'review';
}

interface Props {
  products: Product[];
  metricsMap: Map<string, ProductMetrics>;
  onSelectProduct?: (product: Product) => void;
  activeQuadrant?: ProfitabilityQuadrant | null;
  onSelectQuadrant?: (quadrant: ProfitabilityQuadrant | null) => void;
  thresholds?: { volumeThreshold: number; marginThreshold: number };
  showAdminCost?: boolean;
}

type PerformerMetric = 'revenue' | 'profit' | 'units';

const BAR_COLORS = ['#3B82F6', '#6366F1', '#10B981', '#F59E0B', '#06B6D4', '#8B5CF6', '#EC4899', '#14B8A6'];

export const ProductAnalyticsDashboard: React.FC<Props> = ({
  products,
  metricsMap,
  onSelectProduct,
  activeQuadrant = null,
  onSelectQuadrant,
  thresholds: externalThresholds,
  showAdminCost = false,
}) => {
  const [performerMetric, setPerformerMetric] = useState<PerformerMetric>('revenue');

  // 1. 4-Quadrant Bubble Chart Data (X = Monthly Unit Volume, Y = Net Margin %, Z = Revenue)
  const scatterData = useMemo(() => {
    return products
      .map(p => {
        const m = metricsMap.get(p.id);
        if (!m) return null;
        const monthlySale = Math.round(m.averageMonthlySale);
        if (monthlySale <= 0 && m.totalRevenue <= 0) return null;
        return {
          product: p,
          name: p.brandName,
          composition: p.composition,
          monthlySale,
          margin: Math.round(m.averageMarginPercent * 10) / 10,
          revenue: Math.round(m.totalRevenue),
          netProfit: Math.round(m.totalNetProfit),
          segment: p.segment || 'General',
          scheme: m.economics.schemeLabel,
        };
      })
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
  }, [products, metricsMap]);

  const { volumeThreshold, marginThreshold, yDomain } = useMemo(() => {
    if (scatterData.length === 0) {
      return { volumeThreshold: 50, marginThreshold: 40, yDomain: [20, 60] as [number, number] };
    }
    const sortedVol = [...scatterData].map(d => d.monthlySale).sort((a, b) => a - b);
    const midIdx = Math.floor(sortedVol.length / 2);
    const volMid =
      sortedVol.length % 2 === 0
        ? Math.round((sortedVol[midIdx - 1] + sortedVol[midIdx]) / 2)
        : sortedVol[midIdx];

    const margins = scatterData.map(d => d.margin);
    const minM = Math.min(...margins);
    const maxM = Math.max(...margins);
    const avgM = margins.reduce((s, v) => s + v, 0) / margins.length;
    const mThresh = Math.round(Math.min(50, Math.max(30, avgM)));

    const computedVol = Math.max(10, volMid);
    const computedMargin = mThresh;

    return {
      volumeThreshold: externalThresholds?.volumeThreshold ?? computedVol,
      marginThreshold: externalThresholds?.marginThreshold ?? computedMargin,
      yDomain: [
        Math.max(0, Math.floor((minM - 6) / 5) * 5),
        Math.min(75, Math.ceil((maxM + 6) / 5) * 5),
      ] as [number, number],
    };
  }, [scatterData, externalThresholds]);

  // Top 8 key bubbles get clean direct brand callout labels beside the bubble
  const labeledBubbleNames = useMemo(() => {
    const top = [...scatterData]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8)
      .map(d => d.name);
    return new Set(top);
  }, [scatterData]);

  const renderBubbleBrandLabel = (props: any) => {
    const { x, y, value } = props;
    if (!value || !labeledBubbleNames.has(value)) return null;
    const shortLabel = String(value).length > 14 ? `${String(value).slice(0, 13)}…` : String(value);
    return (
      <text
        x={(Number(x) || 0) + 9}
        y={(Number(y) || 0) + 3}
        className="fill-slate-700 dark:fill-slate-200 text-[10px] font-semibold pointer-events-none select-none"
        textAnchor="start"
      >
        {shortLabel}
      </text>
    );
  };

  // 2. Top Performers Horizontal Bar Chart (with Revenue / Net Profit / Units Sold toggle)
  const topPerformers = useMemo(() => {
    const rows = Array.from(metricsMap.values())
      .map(m => {
        const p = products.find(prod => prod.id === m.productId);
        if (!p) return null;
        const value =
          performerMetric === 'revenue'
            ? Math.round(m.totalRevenue)
            : performerMetric === 'profit'
              ? Math.round(m.totalNetProfit)
              : Math.round(m.totalSoldQty);
        const endLabel =
          performerMetric === 'revenue'
            ? `${formatINR(m.totalRevenue)} · ${m.totalSoldQty.toLocaleString('en-IN')}u`
            : performerMetric === 'profit'
              ? `${formatINR(m.totalNetProfit)} · ${m.totalSoldQty.toLocaleString('en-IN')}u`
              : `${m.totalSoldQty.toLocaleString('en-IN')} units · ${formatINR(m.totalRevenue)}`;
        return {
          product: p,
          name: p.brandName,
          value,
          revenue: Math.round(m.totalRevenue),
          netProfit: Math.round(m.totalNetProfit),
          units: Math.round(m.totalSoldQty),
          marginPct: m.averageMarginPercent,
          endLabel,
        };
      })
      .filter((d): d is NonNullable<typeof d> => d !== null && d.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);

    return rows;
  }, [products, metricsMap, performerMetric]);

  const totalAnomalies = useMemo(
    () => Array.from(metricsMap.values()).reduce((sum, m) => sum + m.priceAnomalies, 0),
    [metricsMap],
  );

  const CustomScatterTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const isHighVol = data.monthlySale >= volumeThreshold;
      const isHighMargin = data.margin >= marginThreshold;
      const quadrantLabel =
        isHighVol && isHighMargin
          ? 'Portfolio Star'
          : !isHighVol && isHighMargin
            ? 'Margin Builder'
            : isHighVol && !isHighMargin
              ? 'Volume Cash Cow'
              : 'Review / Phase-Out';

      return (
        <div className="bg-white dark:bg-[#0e1525] p-3.5 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 max-w-xs">
          <div className="flex items-center justify-between gap-2 mb-1">
            <p className="font-bold text-slate-900 dark:text-white text-sm">{data.name}</p>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              {quadrantLabel}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 line-clamp-2">
            {data.composition}
          </p>
          <div className="space-y-1 text-xs">
            <p className="text-slate-600 dark:text-slate-300 flex justify-between gap-4">
              <span>Units / mo:</span>
              <span className="font-semibold font-mono tabular-nums">{data.monthlySale.toLocaleString('en-IN')}</span>
            </p>
            <p className="text-slate-600 dark:text-slate-300 flex justify-between gap-4">
              <span>Net Margin %:</span>
              <span className="font-semibold font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                {data.margin.toFixed(1)}%
              </span>
            </p>
            <p className="text-slate-600 dark:text-slate-300 flex justify-between gap-4">
              <span>Revenue:</span>
              <span className="font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                {formatINR(data.revenue)}
              </span>
            </p>
          </div>
        </div>
      );
    }
    return null;
  };

  const renderBarEndLabel = (props: any) => {
    const { x, y, width, height, index } = props;
    const row = topPerformers[index];
    if (!row) return null;
    return (
      <text
        x={(Number(x) || 0) + (Number(width) || 0) + 8}
        y={(Number(y) || 0) + (Number(height) || 0) / 2 + 4}
        className="fill-slate-700 dark:fill-slate-200 text-[11px] font-semibold font-mono tabular-nums"
        textAnchor="start"
      >
        {row.endLabel}
      </text>
    );
  };

  return (
    <div className="space-y-5">
      {showAdminCost && totalAnomalies > 0 && (
        <div className="bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl p-4 flex items-start gap-3.5 shadow-xs">
          <div className="bg-rose-100 dark:bg-rose-900/50 p-2 rounded-lg shrink-0">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="text-rose-900 dark:text-rose-200">
            <h4 className="font-bold text-sm tracking-tight">Below-Landing-Cost Billing Anomalies Detected</h4>
            <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5 leading-relaxed">
              Found <strong>{totalAnomalies}</strong> invoice line(s) billed below SKU landing cost. Inspect rows flagged with a warning icon below.
            </p>
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className={`grid grid-cols-1 ${showAdminCost ? 'lg:grid-cols-2' : ''} gap-6 min-w-0`}>
        {/* 4-Quadrant Bubble Chart (Super Admin + Cost View ON Only) */}
        {showAdminCost && (
        <div className="min-w-0 bg-white dark:bg-[#0e1525] p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                Profitability Matrix
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Monthly Volume (X) vs. Net Margin % (Y) · Click any quadrant badge to filter SKUs
              </p>
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-[#141e33] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 tabular-nums">
              Split: {volumeThreshold}u/mo · {marginThreshold}%
            </span>
          </div>

          {scatterData.length > 0 ? (
            <div className="h-[330px] w-full relative">
              {(() => {
                // Position bottom quadrant labels inside the upper-left/upper-right corners of their bottom quadrants,
                // strictly below the horizontal marginThreshold line and well clear of bottom X-axis tick numbers (200, 600).
                const plotHeight = 274; // 330 - 28 (top) - 28 (bottom)
                const threshPx =
                  28 + ((yDomain[1] - marginThreshold) / Math.max(1, yDomain[1] - yDomain[0])) * plotHeight;
                const bottomUpperCornerTopPx = Math.min(235, Math.max(118, Math.round(threshPx) + 8));

                const toggleQuad = (q: ProfitabilityQuadrant) => {
                  onSelectQuadrant?.(activeQuadrant === q ? null : q);
                };

                return (
                  <>
                    {/* Top Quadrants (Upper corners) */}
                    <div className="pointer-events-none absolute left-11 right-5 top-1.5 z-10 flex justify-between text-[10px] font-bold uppercase tracking-wider">
                      <button
                        type="button"
                        onClick={() => toggleQuad('builder')}
                        className={`pointer-events-auto px-2 py-0.5 rounded border transition-all cursor-pointer ${
                          activeQuadrant === 'builder'
                            ? 'bg-indigo-600 text-white border-indigo-600 ring-2 ring-indigo-400/50'
                            : 'bg-indigo-50/95 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/80 dark:text-indigo-300 dark:border-indigo-700/60 hover:border-indigo-400'
                        }`}
                      >
                        Margin Builders
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleQuad('star')}
                        className={`pointer-events-auto px-2 py-0.5 rounded border transition-all cursor-pointer ${
                          activeQuadrant === 'star'
                            ? 'bg-emerald-600 text-white border-emerald-600 ring-2 ring-emerald-400/50'
                            : 'bg-emerald-50/95 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60 hover:border-emerald-400'
                        }`}
                      >
                        Portfolio Stars
                      </button>
                    </div>

                    {/* Bottom Quadrants (Positioned inside upper-left / upper-right corners of bottom quadrants, clear of X-axis ticks) */}
                    <div
                      style={{ top: `${bottomUpperCornerTopPx}px` }}
                      className="pointer-events-none absolute left-11 right-5 z-10 flex justify-between text-[10px] font-bold uppercase tracking-wider"
                    >
                      <button
                        type="button"
                        onClick={() => toggleQuad('review')}
                        className={`pointer-events-auto px-2 py-0.5 rounded border transition-all cursor-pointer ${
                          activeQuadrant === 'review'
                            ? 'bg-rose-600 text-white border-rose-600 ring-2 ring-rose-400/50'
                            : 'bg-rose-50/95 text-rose-700 border-rose-200/80 dark:bg-rose-950/80 dark:text-rose-300 dark:border-rose-700/60 hover:border-rose-400'
                        }`}
                      >
                        REVIEW / PHASE-OUT
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleQuad('cow')}
                        className={`pointer-events-auto px-2 py-0.5 rounded border transition-all cursor-pointer ${
                          activeQuadrant === 'cow'
                            ? 'bg-amber-600 text-white border-amber-600 ring-2 ring-amber-400/50'
                            : 'bg-amber-50/95 text-amber-800 border-amber-200/80 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700/60 hover:border-amber-400'
                        }`}
                      >
                        VOLUME CASH COWS
                      </button>
                    </div>
                  </>
                );
              })()}

              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 28, right: 28, bottom: 28, left: -10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis
                    type="number"
                    dataKey="monthlySale"
                    name="Monthly Volume"
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={10}
                  />
                  <YAxis
                    type="number"
                    dataKey="margin"
                    name="Net Margin"
                    unit="%"
                    domain={yDomain}
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={6}
                  />
                  <ZAxis type="number" dataKey="revenue" range={[110, 620]} name="Revenue" />
                  <ReferenceLine
                    x={volumeThreshold}
                    stroke="#64748b"
                    strokeDasharray="4 4"
                    strokeOpacity={0.65}
                  />
                  <ReferenceLine
                    y={marginThreshold}
                    stroke="#64748b"
                    strokeDasharray="4 4"
                    strokeOpacity={0.65}
                  />
                  <Tooltip
                    content={<CustomScatterTooltip />}
                    cursor={{ strokeDasharray: '3 3', stroke: '#94a3b8' }}
                  />
                  <Scatter
                    name="Products"
                    data={scatterData}
                    onClick={(entry: any) => {
                      if (entry?.product && onSelectProduct) {
                        onSelectProduct(entry.product);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    {scatterData.map((entry, index) => {
                      const q = getProductQuadrant(
                        entry.monthlySale,
                        entry.margin,
                        volumeThreshold,
                        marginThreshold,
                      );
                      const color =
                        q === 'star'
                          ? '#10B981'
                          : q === 'builder'
                            ? '#6366F1'
                            : q === 'cow'
                              ? '#F59E0B'
                              : '#F43F5E';
                      const dimmed = Boolean(activeQuadrant && activeQuadrant !== q);
                      return (
                        <Cell
                          key={`cell-${index}`}
                          fill={color}
                          fillOpacity={dimmed ? 0.2 : 0.8}
                          stroke={color}
                          strokeWidth={dimmed ? 1 : 2}
                        />
                      );
                    })}
                    <LabelList dataKey="name" content={renderBubbleBrandLabel} />
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[320px] w-full flex flex-col items-center justify-center bg-slate-50 dark:bg-[#141e33]/60 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
              <div className="w-12 h-12 bg-white dark:bg-slate-800 rounded-full shadow-xs flex items-center justify-center mb-3">
                <TrendingUp className="w-6 h-6 text-slate-400" />
              </div>
              <p className="text-slate-600 dark:text-slate-300 font-semibold text-sm mb-1">No profitability data</p>
              <p className="text-xs text-slate-400 max-w-[220px] text-center">
                Upload invoices to plot SKU volume vs. net margin quadrants.
              </p>
            </div>
          )}
        </div>
        )}

        {/* Top Performers Horizontal Bar Chart with Toggle */}
        <div className="min-w-0 bg-white dark:bg-[#0e1525] p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                Top Performers by Revenue
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Ranked SKUs with exact Rupee realization &amp; unit volume
              </p>
            </div>

            <div className="inline-flex bg-slate-100 dark:bg-[#141e33] p-1 rounded-lg border border-slate-200/80 dark:border-slate-700">
              {(showAdminCost
                ? ([
                    { id: 'revenue', label: 'Revenue (₹)' },
                    { id: 'profit', label: 'Net Profit (₹)' },
                    { id: 'units', label: 'Units Sold' },
                  ] as const)
                : ([
                    { id: 'revenue', label: 'Revenue (₹)' },
                    { id: 'units', label: 'Units Sold' },
                  ] as const)
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPerformerMetric(opt.id)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
                    performerMetric === opt.id
                      ? 'bg-white dark:bg-[#1b2845] text-blue-700 dark:text-blue-300 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {topPerformers.length > 0 ? (
            <div className="h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topPerformers}
                  layout="vertical"
                  margin={{ top: 6, right: 165, left: 6, bottom: 6 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={true}
                    vertical={false}
                    stroke="rgba(148,163,184,0.2)"
                  />
                  <XAxis type="number" hide />
                  <YAxis
                    dataKey="name"
                    type="category"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 12, fontWeight: 600, fill: '#94a3b8' }}
                    width={122}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.1)' }}
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '10px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                    formatter={(_val: any, _name: any, item: any) => {
                      const p = item?.payload;
                      if (!p) return ['', ''];
                      if (performerMetric === 'profit') {
                        return [`${formatINR(p.netProfit)} (${p.units.toLocaleString('en-IN')} units)`, 'Net Profit'];
                      }
                      if (performerMetric === 'units') {
                        return [`${p.units.toLocaleString('en-IN')} units (${formatINR(p.revenue)})`, 'Units Sold'];
                      }
                      return [`${formatINR(p.revenue)} (${p.units.toLocaleString('en-IN')} units)`, 'Revenue'];
                    }}
                  />
                  <Bar
                    dataKey="value"
                    radius={[0, 6, 6, 0]}
                    barSize={24}
                    onClick={(entry: any) => {
                      if (entry?.product && onSelectProduct) {
                        onSelectProduct(entry.product);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    {topPerformers.map((_entry, index) => (
                      <Cell key={`cell-${index}`} fill={BAR_COLORS[index % BAR_COLORS.length]} fillOpacity={0.9} />
                    ))}
                    <LabelList dataKey="value" content={renderBarEndLabel} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[320px] w-full flex flex-col items-center justify-center bg-slate-50 dark:bg-[#141e33]/60 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
              <div className="w-12 h-12 bg-white dark:bg-slate-800 rounded-full shadow-xs flex items-center justify-center mb-3">
                <BarChart2 className="w-6 h-6 text-slate-400" />
              </div>
              <p className="text-slate-600 dark:text-slate-300 font-semibold text-sm mb-1">No performance data</p>
              <p className="text-xs text-slate-400 max-w-[220px] text-center">
                Upload invoices to see highest grossing SKUs.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
