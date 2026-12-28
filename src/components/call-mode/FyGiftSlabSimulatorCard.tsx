import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, Gift, TrendingUp } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { formatINR, formatLakh } from '../crm-dashboard/format';
import type { Customer, Invoice, Sale, YearlyIncentiveSlab } from '../../types';

interface FyGiftSlabSimulatorCardProps {
  customer: Customer;
  customerSales: Sale[];
  customerInvoices: Invoice[];
}

function getCurrentIndianFyInfo(now: Date) {
  const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const start = new Date(fyStartYear, 3, 1);
  const end = new Date(fyStartYear + 1, 2, 31, 23, 59, 59);
  const monthsElapsed = Math.max(
    1,
    (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth()) + 1,
  );
  const remainingMonths = Math.max(1, 12 - monthsElapsed + 1);
  return {
    label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`,
    start,
    end,
    monthsElapsed,
    remainingMonths,
  };
}

export const FyGiftSlabSimulatorCard: React.FC<FyGiftSlabSimulatorCardProps> = ({
  customer,
  customerSales,
  customerInvoices,
}) => {
  const { yearlyIncentiveSlabs } = useLeads();
  const now = useMemo(() => new Date(), []);
  const fy = useMemo(() => getCurrentIndianFyInfo(now), [now]);

  const activeSlabs = useMemo(
    () =>
      yearlyIncentiveSlabs
        .filter((s) => s.isActive && s.appliesTo !== 'LEAD')
        .sort((a, b) => a.minAnnualTurnover - b.minAnnualTurnover),
    [yearlyIncentiveSlabs],
  );

  const metrics = useMemo(() => {
    const activeInvoices = customerInvoices.filter(
      (i) => !i.isSuperseded && i.reconciliationSource !== 'SUPERSEDED_BY_MARG',
    );
    const salesYtd = customerSales
      .filter((s) => {
        if (s.isSuperseded) return false;
        const d = new Date(s.date);
        return !Number.isNaN(d.getTime()) && d >= fy.start && d <= fy.end;
      })
      .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

    const invYtd = activeInvoices
      .filter((inv) => {
        const d = new Date(inv.date);
        return !Number.isNaN(d.getTime()) && d >= fy.start && d <= fy.end;
      })
      .reduce((sum, inv) => sum + (Number(inv.totalAmount) || 0), 0);

    const fyYtdSales = Math.max(salesYtd, invYtd, Number(customer.salesThisMonth) || 0);
    const pastMonthlyAvg = Math.round(fyYtdSales / fy.monthsElapsed);
    return { fyYtdSales: Math.round(fyYtdSales), pastMonthlyAvg };
  }, [customer, customerSales, customerInvoices, fy]);

  const defaultSlabId = useMemo(() => {
    if (activeSlabs.length === 0) return '';
    const nextUnreached = activeSlabs.find((s) => s.minAnnualTurnover > metrics.fyYtdSales);
    return (nextUnreached || activeSlabs[activeSlabs.length - 1]).id;
  }, [activeSlabs, metrics.fyYtdSales]);

  const [selectedSlabId, setSelectedSlabId] = useState<string>('');

  const activeSlab: YearlyIncentiveSlab | null = useMemo(() => {
    if (activeSlabs.length === 0) return null;
    return activeSlabs.find((s) => s.id === (selectedSlabId || defaultSlabId)) || activeSlabs[0];
  }, [activeSlabs, selectedSlabId, defaultSlabId]);

  if (activeSlabs.length === 0 || !activeSlab) {
    return (
      <section className="rounded-xl border border-dashed border-border bg-card p-4 text-xs text-muted-foreground">
        <div className="flex items-center gap-2 font-semibold text-foreground">
          <Gift className="h-4 w-4 text-amber-500" />
          FY Sales Slab Gift Simulator ({fy.label})
        </div>
        <p className="mt-1">
          No active FY slabs configured yet. Add slabs &amp; gift articles inside{' '}
          <strong className="text-foreground">Admin Panel → Yearly Incentive Slabs</strong>.
        </p>
      </section>
    );
  }

  const targetTurnover = Number(activeSlab.minAnnualTurnover) || 0;
  const shortfall = Math.max(0, targetTurnover - metrics.fyYtdSales);
  const progressPct = targetTurnover > 0 ? Math.min(100, Math.round((metrics.fyYtdSales / targetTurnover) * 100)) : 100;
  const requiredMonthlyRunRate = Math.round(shortfall / fy.remainingMonths);
  const monthlyGap = requiredMonthlyRunRate - metrics.pastMonthlyAvg;
  const isUnlocked = shortfall === 0;
  const isOnTrack = isUnlocked || monthlyGap <= 0;

  return (
    <section className="rounded-xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-card to-card p-3.5 shadow-sm flex flex-col gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300">
            <Gift className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                {fy.label} Gift Slab Simulator
              </span>
              <span className="text-[10px] text-muted-foreground">· {fy.remainingMonths}m left</span>
            </div>
            <p className="truncate text-sm font-bold text-foreground">
              {activeSlab.giftArticleName || activeSlab.bonusReward || activeSlab.slabName}
              {activeSlab.giftCategory && (
                <span className="ml-1.5 text-[10px] font-semibold text-muted-foreground">
                  ({activeSlab.giftCategory})
                </span>
              )}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
            isUnlocked
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : isOnTrack
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
          }`}
        >
          {isUnlocked ? (
            <>
              <CheckCircle2 className="h-3 w-3" /> Unlocked!
            </>
          ) : isOnTrack ? (
            <>
              <TrendingUp className="h-3 w-3" /> On Track
            </>
          ) : (
            <>Needs +{formatLakh(monthlyGap)}/mo boost</>
          )}
        </span>
      </div>

      {/* Interactive Slab Pills */}
      <div className="flex flex-wrap gap-1">
        {activeSlabs.map((slab) => {
          const isSelected = slab.id === activeSlab.id;
          return (
            <button
              key={slab.id}
              type="button"
              onClick={() => setSelectedSlabId(slab.id)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                isSelected
                  ? 'border-amber-500 bg-amber-500 text-slate-950 font-bold'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              <Award className="h-2.5 w-2.5" />
              {slab.slabName} ({formatLakh(slab.minAnnualTurnover)})
            </button>
          );
        })}
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] tabular-nums">
          <span className="text-muted-foreground">
            YTD: <strong className="text-foreground">{formatLakh(metrics.fyYtdSales)}</strong>
          </span>
          <span className="font-mono font-bold text-foreground">
            {progressPct}% of {formatLakh(targetTurnover)}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isOnTrack ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-3 gap-2 pt-0.5 text-[11px]">
        <div className="rounded-lg border border-border bg-background/70 px-2.5 py-1.5">
          <p className="text-[9px] font-bold uppercase text-muted-foreground">Shortfall</p>
          <p className="font-mono font-bold tabular-nums text-foreground">
            {isUnlocked ? '₹0' : formatLakh(shortfall)}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-background/70 px-2.5 py-1.5">
          <p className="text-[9px] font-bold uppercase text-muted-foreground">Req. Run-Rate</p>
          <p className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-300">
            {isUnlocked ? 'Done' : `${formatLakh(requiredMonthlyRunRate)}/mo`}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-background/70 px-2.5 py-1.5">
          <p className="text-[9px] font-bold uppercase text-muted-foreground">Past Avg</p>
          <p className="font-mono font-bold tabular-nums text-foreground" title={formatINR(metrics.pastMonthlyAvg)}>
            {formatLakh(metrics.pastMonthlyAvg)}/mo
          </p>
        </div>
      </div>
    </section>
  );
};
