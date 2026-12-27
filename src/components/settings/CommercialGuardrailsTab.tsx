import React from 'react';
import { Activity, AlertTriangle, Percent, ShieldAlert } from 'lucide-react';
import { formatLakhs } from '../../lib/currencyFormat';
import { formatIndianNumber, parseIndianNumber, type EnterpriseSettings } from '../../lib/workspace';

interface CommercialGuardrailsTabProps {
  guardrails: EnterpriseSettings['guardrails'];
  onChange: (next: EnterpriseSettings['guardrails']) => void;
}

export const CommercialGuardrailsTab: React.FC<CommercialGuardrailsTabProps> = ({
  guardrails,
  onChange,
}) => {
  const update = <K extends keyof EnterpriseSettings['guardrails']>(
    field: K,
    value: EnterpriseSettings['guardrails'][K],
  ) => {
    onChange({ ...guardrails, [field]: value });
  };

  const updateTier = (
    tier: keyof EnterpriseSettings['guardrails']['tierCutoffs'],
    raw: string,
  ) => {
    onChange({
      ...guardrails,
      tierCutoffs: {
        ...guardrails.tierCutoffs,
        [tier]: parseIndianNumber(raw),
      },
    });
  };

  const hardFloor = Number(guardrails.hardMarginFloorPct) || 0;
  const mgrFloor = Number(guardrails.managerApprovalMinMarginPct) || 0;
  const autoFloor = Number(guardrails.repAutoApprovedMarginPct) || 0;
  const isMarginInverted = hardFloor > mgrFloor || mgrFloor >= autoFloor;
  const maxBand = Math.max(50, autoFloor + 15);
  const blockedW = Math.max(0, Math.min(100, (hardFloor / maxBand) * 100));
  const escalatedW = Math.max(0, Math.min(100 - blockedW, ((mgrFloor - hardFloor) / maxBand) * 100));
  const asmW = Math.max(0, Math.min(100 - blockedW - escalatedW, ((autoFloor - mgrFloor) / maxBand) * 100));
  const autoW = Math.max(0, 100 - blockedW - escalatedW - asmW);

  return (
    <div className="space-y-5">
      {/* 1. Pricing & Scheme Margin Floors */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs">
        <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600 dark:bg-indigo-400" />
        <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Percent className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Pricing &amp; Scheme Margin Floors
              </h3>
              <p className="text-xs text-muted-foreground">
                Governs Rep Auto-Approval, Manager Escalation, Hard Net-Margin Floor, and Slow-Moving Clearance.
              </p>
            </div>
          </div>
          {isMarginInverted && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-2.5 py-0.5 text-[10.5px] font-bold text-rose-700 dark:text-rose-300">
              <AlertTriangle className="size-3" /> Check floor order (Hard ≤ ASM &lt; Auto)
            </span>
          )}
        </div>

        {/* Live Visual Tier Band Ruler */}
        <div className="px-5 pt-4 space-y-1.5">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="bg-rose-500 transition-all" style={{ width: `${blockedW}%` }} title={`Blocked: < ${hardFloor}%`} />
            <div className="bg-orange-400 transition-all" style={{ width: `${escalatedW}%` }} title={`Director Escalation: ${hardFloor}%–${mgrFloor}%`} />
            <div className="bg-amber-400 transition-all" style={{ width: `${asmW}%` }} title={`ASM Approval: ${mgrFloor}%–${autoFloor}%`} />
            <div className="bg-emerald-500 transition-all" style={{ width: `${autoW}%` }} title={`Auto-Approved: > ${autoFloor}%`} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-rose-500" /> Blocked &lt;{hardFloor}%</span>
            {mgrFloor > hardFloor && (
              <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-orange-400" /> Escalated {hardFloor}–{mgrFloor}%</span>
            )}
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-amber-400" /> ASM Sign-off {mgrFloor}–{autoFloor}%</span>
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-emerald-500" /> Auto-Approved &gt;{autoFloor}%</span>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5">
            <label className="block text-xs font-bold text-foreground mb-1">
              Rep Auto-Approved (&gt;%)
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={guardrails.repAutoApprovedMarginPct}
              onChange={(e) => update('repAutoApprovedMarginPct', Number(e.target.value) || 0)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono font-bold text-foreground"
            />
            <span className="mt-1 block text-[11px] text-emerald-700 dark:text-emerald-300">
              Above {guardrails.repAutoApprovedMarginPct}% clears instantly
            </span>
          </div>

          <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3.5">
            <label className="block text-xs font-bold text-foreground mb-1">
              Manager Approval Floor (%)
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={guardrails.managerApprovalMinMarginPct}
              onChange={(e) => update('managerApprovalMinMarginPct', Number(e.target.value) || 0)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono font-bold text-foreground"
            />
            <span className="mt-1 block text-[11px] text-amber-700 dark:text-amber-300">
              {guardrails.managerApprovalMinMarginPct}–{guardrails.repAutoApprovedMarginPct}% requires ASM sign-off
            </span>
          </div>

          <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3.5">
            <label className="block text-xs font-bold text-foreground mb-1">
              Hard Margin Floor (%)
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={guardrails.hardMarginFloorPct}
              onChange={(e) => update('hardMarginFloorPct', Number(e.target.value) || 0)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono font-bold text-foreground"
            />
            <span className="mt-1 block text-[11px] text-rose-700 dark:text-rose-300">
              Below {guardrails.hardMarginFloorPct}% blocked on Deal Desk
            </span>
          </div>

          <div className="rounded-lg border border-border bg-muted/20 p-3.5">
            <label className="block text-xs font-bold text-foreground mb-1">
              Slow-Moving Velocity Window
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={15}
                max={365}
                value={guardrails.slowMovingDaysThreshold}
                onChange={(e) => update('slowMovingDaysThreshold', Number(e.target.value) || 90)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono font-bold text-foreground"
              />
              <span className="text-xs font-semibold text-muted-foreground">days</span>
            </div>
            <span className="mt-1 block text-[11px] text-muted-foreground">
              Triggers 5+1 / 10+2 scheme advisor
            </span>
          </div>
        </div>
      </section>

      {/* 2. Credit & Dispatch Gate Rules */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex items-center gap-2.5">
          <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          <div>
            <h3 className="text-sm font-bold text-foreground">Credit &amp; Statutory Dispatch Gate Rules</h3>
            <p className="text-xs text-muted-foreground">
              Controls default credit terms, auto credit-hold triggers, and Drug License 20B/21B dispatch enforcement.
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Default Credit Days
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={guardrails.defaultCreditDays}
                  onChange={(e) => update('defaultCreditDays', Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono font-bold text-foreground"
                />
                <span className="text-xs text-muted-foreground shrink-0">days</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Default Sanctioned Credit Limit (₹)
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-sm font-bold text-muted-foreground">₹</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatIndianNumber(guardrails.defaultCreditLimit)}
                  onChange={(e) => update('defaultCreditLimit', parseIndianNumber(e.target.value))}
                  className="w-full rounded-lg border border-input bg-background pl-8 pr-16 py-2 text-sm font-mono font-bold text-foreground"
                />
                <span className="absolute right-2.5 text-[11px] font-bold text-primary">
                  {formatLakhs(guardrails.defaultCreditLimit)}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Auto Credit-Hold Overdue Days
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={guardrails.autoCreditHoldOverdueDays}
                  onChange={(e) => update('autoCreditHoldOverdueDays', Number(e.target.value) || 45)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono font-bold text-foreground"
                />
                <span className="text-xs text-muted-foreground shrink-0">days</span>
              </div>
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/25 p-4 cursor-pointer">
            <div>
              <span className="text-sm font-bold text-foreground block">
                Block Dispatch on Expired Drug License (Form 20B / 21B)
              </span>
              <span className="text-xs text-muted-foreground">
                Flags partners as statutory dispatch-blocked in Call Mode and Action Queue when Form 20B or 21B is expired.
              </span>
            </div>
            <input
              type="checkbox"
              checked={guardrails.blockDispatchOnExpiredDl}
              onChange={(e) => update('blockDispatchOnExpiredDl', e.target.checked)}
              className="h-5 w-5 rounded border-input accent-primary cursor-pointer shrink-0"
            />
          </label>
        </div>
      </section>

      {/* 3. Churn & Tier Thresholds */}
      <section className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5 flex items-center gap-2.5">
          <Activity className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <div>
            <h3 className="text-sm font-bold text-foreground">Churn Radar &amp; Partner Tier Cutoffs</h3>
            <p className="text-xs text-muted-foreground">
              Reorder cycle drift alerts, high-churn dormancy days, and monthly billing thresholds by tier.
            </p>
          </div>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-lg border border-border bg-muted/20 p-3.5">
              <label className="block text-xs font-bold text-foreground mb-1">
                Silent Attrition Drift Tolerance (+Days beyond normal cycle)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={guardrails.silentAttritionDriftDays}
                  onChange={(e) => update('silentAttritionDriftDays', Number(e.target.value) || 5)}
                  className="w-28 rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono font-bold text-foreground"
                />
                <span className="text-xs text-muted-foreground">days past average reorder cycle</span>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/20 p-3.5">
              <label className="block text-xs font-bold text-foreground mb-1">
                High Churn Inactive Cutoff
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={15}
                  max={180}
                  value={guardrails.highChurnInactiveDays}
                  onChange={(e) => update('highChurnInactiveDays', Number(e.target.value) || 60)}
                  className="w-28 rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono font-bold text-foreground"
                />
                <span className="text-xs text-muted-foreground">days without fresh billing</span>
              </div>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">
              Monthly Billing Cutoffs by Partner Tier (₹ / Month)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  { key: 'platinum', label: 'Platinum Tier ≥' },
                  { key: 'gold', label: 'Gold Tier ≥' },
                  { key: 'silver', label: 'Silver Tier ≥' },
                  { key: 'bronze', label: 'Bronze Tier ≥' },
                ] as const
              ).map((item) => {
                const val = guardrails.tierCutoffs[item.key];
                return (
                  <div key={item.key} className="rounded-lg border border-border bg-muted/20 p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-foreground">{item.label}</span>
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
                        onChange={(e) => updateTier(item.key, e.target.value)}
                        className="w-full rounded-md border border-input bg-background pl-6 pr-2 py-1.5 text-xs font-mono font-bold text-foreground"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
