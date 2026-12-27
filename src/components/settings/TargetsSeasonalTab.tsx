import React from 'react';
import { AlertTriangle, CalendarRange, RotateCcw, Sparkles, Target, Users } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import { formatOwnerShortName } from '../../lib/partnerDisplay';
import {
  buildDefaultFyQuotas,
  FY_MONTH_META,
  formatIndianNumber,
  parseIndianNumber,
  type EnterpriseSettings,
  type ExecutiveGoalSetting,
  type ExecutiveRole,
  type FyMonthKey,
} from '../../lib/workspace';

// Indian PCD Pharma realistic seasonality weights across Apr–Mar (sums to 1.00):
// Slightly softer Q1 summer start, strong Q2 monsoon anti-infectives & Q3 winter respiratory, firm Q4 close
const PHARMA_MONTH_FACTORS: Record<FyMonthKey, number> = {
  apr: 0.068,
  may: 0.070,
  jun: 0.072,
  jul: 0.088,
  aug: 0.092,
  sep: 0.090,
  oct: 0.088,
  nov: 0.092,
  dec: 0.090,
  jan: 0.085,
  feb: 0.080,
  mar: 0.085,
};

interface TargetsSeasonalTabProps {
  targets: EnterpriseSettings['targets'];
  availableOwners: string[];
  onChange: (next: EnterpriseSettings['targets']) => void;
}

const ROLE_OPTIONS: ExecutiveRole[] = [
  'Senior Exec',
  'Acquisition Exec',
  'Account Manager',
  'Inside Sales Exec',
];

export const TargetsSeasonalTab: React.FC<TargetsSeasonalTabProps> = ({
  targets,
  availableOwners,
  onChange,
}) => {
  const seasonalSum =
    targets.seasonalWeights.days1to10Pct +
    targets.seasonalWeights.days11to20Pct +
    targets.seasonalWeights.days21toEndPct;

  const totalFyQuota = FY_MONTH_META.reduce(
    (sum, m) => sum + (Number(targets.fyQuotas[m.key]) || 0),
    0,
  );

  // Merge configured executive matrix rows with any extra owners present in CRM customers
  const mergedMatrix: ExecutiveGoalSetting[] = React.useMemo(() => {
    const existing = new Map(targets.executiveMatrix.map((r) => [r.owner, r]));
    const rows = [...targets.executiveMatrix];
    for (const owner of availableOwners) {
      if (!existing.has(owner)) {
        rows.push({
          owner,
          role: 'Inside Sales Exec',
          monthlyTarget: 1000000,
          dailyCallGoal: 25,
          dailyQuoteGoal: 6,
        });
      }
    }
    return rows;
  }, [targets.executiveMatrix, availableOwners]);

  const handleMonthlyTargetChange = (raw: string) => {
    const val = parseIndianNumber(raw);
    onChange({ ...targets, monthlyRevenueTarget: val });
  };

  const handleApplyToAllFyMonths = () => {
    onChange({
      ...targets,
      fyQuotas: buildDefaultFyQuotas(targets.monthlyRevenueTarget),
    });
  };

  const handleApplySeasonalCurve = () => {
    const annual = Math.max(0, Math.round(targets.monthlyRevenueTarget * 12));
    const next = { ...targets.fyQuotas };
    for (const m of FY_MONTH_META) {
      next[m.key] = Math.round((annual * PHARMA_MONTH_FACTORS[m.key]) / 1000) * 1000;
    }
    onChange({ ...targets, fyQuotas: next });
  };

  const quarterTotals = {
    q1: (Number(targets.fyQuotas.apr) || 0) + (Number(targets.fyQuotas.may) || 0) + (Number(targets.fyQuotas.jun) || 0),
    q2: (Number(targets.fyQuotas.jul) || 0) + (Number(targets.fyQuotas.aug) || 0) + (Number(targets.fyQuotas.sep) || 0),
    q3: (Number(targets.fyQuotas.oct) || 0) + (Number(targets.fyQuotas.nov) || 0) + (Number(targets.fyQuotas.dec) || 0),
    q4: (Number(targets.fyQuotas.jan) || 0) + (Number(targets.fyQuotas.feb) || 0) + (Number(targets.fyQuotas.mar) || 0),
  };

  const fyChartData = FY_MONTH_META.map((m) => ({
    label: m.label.slice(0, 3),
    value: Number(targets.fyQuotas[m.key]) || 0,
  }));

  const handleFyMonthChange = (key: FyMonthKey, raw: string) => {
    const val = parseIndianNumber(raw);
    onChange({
      ...targets,
      fyQuotas: { ...targets.fyQuotas, [key]: val },
    });
  };

  const handleWeightChange = (
    field: keyof EnterpriseSettings['targets']['seasonalWeights'],
    value: number,
  ) => {
    onChange({
      ...targets,
      seasonalWeights: {
        ...targets.seasonalWeights,
        [field]: Math.max(0, Math.min(100, Math.round(value) || 0)),
      },
    });
  };

  const handleExecutiveUpdate = (
    owner: string,
    patch: Partial<ExecutiveGoalSetting>,
  ) => {
    const nextMatrix = mergedMatrix.map((row) =>
      row.owner === owner ? { ...row, ...patch } : row,
    );
    onChange({ ...targets, executiveMatrix: nextMatrix });
  };

  const totalExecQuotas = mergedMatrix.reduce((s, r) => s + (r.monthlyTarget || 0), 0);

  return (
    <div className="space-y-6">
      {/* Default Monthly Revenue Target + Indian Formatting */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Target className="h-4 w-4 text-primary" />
            <div>
              <h3 className="text-sm font-bold text-foreground">Default Monthly Revenue Target</h3>
              <p className="text-xs text-muted-foreground">
                Synced directly to Supabase user settings and Dashboard / Analytics pacing calculations.
              </p>
            </div>
          </div>
          <span className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-3 py-1 text-xs font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
            {formatLakhs(targets.monthlyRevenueTarget).replace('L', ' Lakhs')}
          </span>
        </div>

        <div className="p-5 flex flex-wrap items-end justify-between gap-4">
          <div className="w-full max-w-md">
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Monthly Revenue Target (₹ Indian Comma Format)
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-3 text-sm font-bold text-muted-foreground">₹</span>
              <input
                type="text"
                inputMode="numeric"
                value={formatIndianNumber(targets.monthlyRevenueTarget)}
                onChange={(e) => handleMonthlyTargetChange(e.target.value)}
                className="w-full rounded-lg border border-input bg-background pl-8 pr-28 py-2.5 text-sm font-mono font-bold text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <span className="absolute right-2.5 rounded bg-muted px-2 py-0.5 text-[11px] font-bold text-primary tabular-nums">
                {formatLakhs(targets.monthlyRevenueTarget)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleApplyToAllFyMonths}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              Even 12× ({formatLakhs(targets.monthlyRevenueTarget)})
            </button>
            <button
              type="button"
              onClick={handleApplySeasonalCurve}
              title="Distributes annual target using Indian PCD Pharma seasonality (stronger Monsoon Q2 & Winter Q3)"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-3 text-xs font-semibold text-white cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Apply Pharma Seasonal Curve
            </button>
          </div>
        </div>
      </section>

      {/* 12-Month FY Quota Table (Apr – Mar) */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs">
        <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
        <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <CalendarRange className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="text-sm font-bold text-foreground">12-Month Financial Year Quota Table (Apr – Mar)</h3>
              <p className="text-xs text-muted-foreground">
                Configure seasonal peak months (Monsoon Antibiotics Q2, Winter Respiratory Q3) individually.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {totalFyQuota === 0 && targets.monthlyRevenueTarget > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-2 py-0.5 text-[10.5px] font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="size-3" /> Unallocated — click Curve or Even 12×
              </span>
            )}
            <span className="text-xs font-bold text-foreground font-mono tabular-nums">
              FY Quota: {formatLakhs(totalFyQuota)} ({formatINR(totalFyQuota)})
            </span>
          </div>
        </div>

        {/* Quarterly Subtotal Strip + Compact Distribution Chart */}
        {totalFyQuota > 0 && (
          <div className="px-5 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
            <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2 text-[11px] tabular-nums">
              {[
                { label: 'Q1 Apr–Jun', val: quarterTotals.q1 },
                { label: 'Q2 Jul–Sep', val: quarterTotals.q2 },
                { label: 'Q3 Oct–Dec', val: quarterTotals.q3 },
                { label: 'Q4 Jan–Mar', val: quarterTotals.q4 },
              ].map((q) => (
                <div key={q.label} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-2.5 py-1.5">
                  <span className="text-[10px] font-semibold uppercase text-slate-500">{q.label}</span>
                  <p className="font-mono font-bold text-slate-900 dark:text-white">{formatLakhs(q.val)}</p>
                </div>
              ))}
            </div>
            <div className="lg:col-span-7 h-[98px] rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30 p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={fyChartData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 9.5, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 9, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 100000).toFixed(0)}L`} />
                  <Tooltip formatter={(v: unknown) => formatINR(Number(v) || 0)} contentStyle={{ fontSize: '11px', borderRadius: '8px' }} />
                  <Bar dataKey="value" fill="#0F1E3D" radius={[3, 3, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        <div className="p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {FY_MONTH_META.map((m) => {
            const val = Number(targets.fyQuotas[m.key]) || 0;
            return (
              <div key={m.key} className="rounded-lg border border-border bg-muted/20 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">{m.label}</span>
                  <span className="text-[11px] font-semibold text-primary tabular-nums">
                    {formatLakhs(val)}
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">₹</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatIndianNumber(val)}
                    onChange={(e) => handleFyMonthChange(m.key, e.target.value)}
                    aria-label={`${m.label} quota`}
                    className="w-full rounded-md border border-input bg-background pl-6 pr-2 py-1.5 text-xs font-mono font-semibold text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Intra-Month Seasonal Pacing Weights */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground">Intra-Month PCD Seasonal Pacing Curve</h3>
            <p className="text-xs text-muted-foreground">
              Defines expected cumulative billing share across the month (default: 40% / 22% / 38%).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                seasonalSum === 100
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
              }`}
            >
              Total: {seasonalSum}% {seasonalSum === 100 ? '✓' : '(Must equal 100%)'}
            </span>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...targets,
                  seasonalWeights: { days1to10Pct: 40, days11to20Pct: 22, days21toEndPct: 38 },
                })
              }
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset 40/22/38
            </button>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-lg border border-border bg-muted/20 p-3.5">
            <label className="block text-xs font-bold text-foreground mb-1">
              Days 1–10 (Stockist Replenishment)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={100}
                value={targets.seasonalWeights.days1to10Pct}
                onChange={(e) => handleWeightChange('days1to10Pct', Number(e.target.value))}
                className="w-24 rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-mono font-bold text-foreground"
              />
              <span className="text-xs font-semibold text-muted-foreground">% of monthly target</span>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/20 p-3.5">
            <label className="block text-xs font-bold text-foreground mb-1">
              Days 11–20 (Mid-Month Trough)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={100}
                value={targets.seasonalWeights.days11to20Pct}
                onChange={(e) => handleWeightChange('days11to20Pct', Number(e.target.value))}
                className="w-24 rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-mono font-bold text-foreground"
              />
              <span className="text-xs font-semibold text-muted-foreground">% of monthly target</span>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/20 p-3.5">
            <label className="block text-xs font-bold text-foreground mb-1">
              Days 21–31 (Month-End Closing Wave)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={100}
                value={targets.seasonalWeights.days21toEndPct}
                onChange={(e) => handleWeightChange('days21toEndPct', Number(e.target.value))}
                className="w-24 rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-mono font-bold text-foreground"
              />
              <span className="text-xs font-semibold text-muted-foreground">% of monthly target</span>
            </div>
          </div>
        </div>
      </section>

      {/* Executive Quota & Activity Matrix */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Inside-Sales Executive Quota &amp; Activity Matrix
              </h3>
              <p className="text-xs text-muted-foreground">
                Editable monthly revenue quota, daily outbound call goal, and daily quote goal per rep.
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-foreground font-mono tabular-nums">
            Allocated Team Quotas: {formatLakhs(totalExecQuotas)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-muted/50 text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-3">Executive</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Monthly Revenue Quota (₹)</th>
                <th className="px-4 py-3">Daily Call Goal</th>
                <th className="px-4 py-3">Daily Quote Goal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {mergedMatrix.map((row) => (
                <tr key={row.owner} className="hover:bg-muted/20">
                  <td className="px-4 py-3 font-bold text-foreground whitespace-nowrap" title={row.owner}>
                    {formatOwnerShortName(row.owner)}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={row.role}
                      onChange={(e) =>
                        handleExecutiveUpdate(row.owner, { role: e.target.value as ExecutiveRole })
                      }
                      className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-foreground cursor-pointer"
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="relative w-40">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">₹</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatIndianNumber(row.monthlyTarget)}
                          onChange={(e) =>
                            handleExecutiveUpdate(row.owner, {
                              monthlyTarget: parseIndianNumber(e.target.value),
                            })
                          }
                          className="w-full rounded-md border border-input bg-background pl-6 pr-2 py-1.5 text-xs font-mono font-bold text-foreground"
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-primary tabular-nums">
                        {formatLakhs(row.monthlyTarget)}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={row.dailyCallGoal}
                      onChange={(e) =>
                        handleExecutiveUpdate(row.owner, {
                          dailyCallGoal: Math.max(0, Math.round(Number(e.target.value) || 0)),
                        })
                      }
                      className="w-24 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono font-bold text-foreground"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={row.dailyQuoteGoal}
                      onChange={(e) =>
                        handleExecutiveUpdate(row.owner, {
                          dailyQuoteGoal: Math.max(0, Math.round(Number(e.target.value) || 0)),
                        })
                      }
                      className="w-24 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono font-bold text-foreground"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
