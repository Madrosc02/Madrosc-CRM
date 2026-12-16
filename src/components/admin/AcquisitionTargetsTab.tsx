import React, { useMemo, useState } from 'react';
import { Calendar, Check, IndianRupee, Save, Target, Users } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { LEAD_EXECUTIVES } from '../../lib/leadsEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import Spinner from '../ui/Spinner';

interface AcquisitionTargetsTabProps {
  onAuditLog?: (entry: {
    actionTitle: string;
    targetRecord: string;
    details: string;
    severity?: 'info' | 'warning' | 'critical';
  }) => void;
}

export const AcquisitionTargetsTab: React.FC<AcquisitionTargetsTabProps> = ({ onAuditLog }) => {
  const { acquisitionTargets, upsertExecutiveTarget } = useLeads();
  const { addToast } = useToast();

  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const [monthKey, setMonthKey] = useState<string>(currentMonthKey);
  const [drafts, setDrafts] = useState<
    Record<string, { revenue: string; conversions: string }>
  >({});
  const [savingExec, setSavingExec] = useState<string | null>(null);
  const [savedExec, setSavedExec] = useState<string | null>(null);

  const rows = useMemo(() => {
    return LEAD_EXECUTIVES.map((exec) => {
      const match = acquisitionTargets.find(
        (t) => t.monthKey === monthKey && t.executiveName === exec,
      );
      const fallback = acquisitionTargets.find((t) => t.executiveName === exec);
      const rev = drafts[exec]?.revenue ?? String(match?.targetRevenue ?? fallback?.targetRevenue ?? 500000);
      const conv =
        drafts[exec]?.conversions ?? String(match?.targetConversions ?? fallback?.targetConversions ?? 4);
      return {
        exec,
        revenue: rev,
        conversions: conv,
      };
    });
  }, [acquisitionTargets, monthKey, drafts]);

  const totalTeamRevenue = useMemo(
    () => rows.reduce((sum, r) => sum + (Number(r.revenue) || 0), 0),
    [rows],
  );
  const totalTeamConversions = useMemo(
    () => rows.reduce((sum, r) => sum + (Number(r.conversions) || 0), 0),
    [rows],
  );

  const handleSave = async (exec: string, revStr: string, convStr: string) => {
    const rev = Math.max(0, Number(revStr) || 0);
    const conv = Math.max(0, Math.round(Number(convStr) || 0));
    setSavingExec(exec);
    try {
      await upsertExecutiveTarget({
        monthKey,
        executiveName: exec,
        targetRevenue: rev,
        targetConversions: conv,
      });
      setSavedExec(exec);
      setTimeout(() => setSavedExec((prev) => (prev === exec ? null : prev)), 1800);
      addToast(`Saved ${monthKey} target for ${exec}: ${formatINR(rev)} / ${conv} parties.`, 'success');
      onAuditLog?.({
        actionTitle: 'Updated Acquisition Quota',
        targetRecord: `${exec} (${monthKey})`,
        details: `Set monthly revenue target to ${formatINR(rev)} and partner conversion quota to ${conv}.`,
        severity: 'info',
      });
    } catch (err: any) {
      addToast(err?.message || 'Failed to save acquisition target', 'error');
    } finally {
      setSavingExec(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <Target className="size-4 text-primary" />
            Executive Monthly Acquisition Quotas
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Configure monthly Opening Revenue Target (₹) and New Partner Conversion quotas powering Acquisition Command KPIs and daily ask rates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-semibold text-foreground">
            <Calendar className="size-3.5 text-muted-foreground" />
            <span>Quota Month:</span>
            <input
              type="month"
              value={monthKey}
              onChange={(e) => {
                setMonthKey(e.target.value);
                setDrafts({});
              }}
              className="bg-transparent font-mono text-xs focus:outline-none"
            />
          </label>
          <div className="rounded-lg border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
            Team Combined: <span className="font-mono font-bold">{formatLakhs(totalTeamRevenue)}</span> ·{' '}
            <span className="tabular-nums font-bold">{totalTeamConversions} Parties</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {rows.map((row) => {
          const revNum = Number(row.revenue) || 0;
          const isSaving = savingExec === row.exec;
          const justSaved = savedExec === row.exec;
          return (
            <div
              key={row.exec}
              className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs"
            >
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-full bg-info-soft text-xs font-bold text-primary">
                    {row.exec.charAt(0)}
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">{row.exec}</h3>
                    <p className="text-[11px] text-muted-foreground">Inside-Sales Executive</p>
                  </div>
                </div>
                <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                  {monthKey}
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 flex items-center justify-between font-semibold text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <IndianRupee className="size-3" /> Revenue Target (₹)
                    </span>
                    <span className="font-mono text-foreground">{formatLakhs(revNum)}</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={25000}
                    value={row.revenue}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [row.exec]: { revenue: e.target.value, conversions: row.conversions },
                      }))
                    }
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-sm font-semibold text-foreground"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 font-semibold text-muted-foreground">
                    <Users className="size-3" /> New Partner Conversion Quota
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={row.conversions}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [row.exec]: { revenue: row.revenue, conversions: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-sm font-semibold text-foreground"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSave(row.exec, row.revenue, row.conversions)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
              >
                {isSaving ? (
                  <Spinner className="size-3.5" />
                ) : justSaved ? (
                  <Check className="size-3.5" />
                ) : (
                  <Save className="size-3.5" />
                )}
                {justSaved ? 'Quota Saved' : `Save ${row.exec} Target`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
