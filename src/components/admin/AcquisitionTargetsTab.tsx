import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  IndianRupee,
  Save,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { useTeamMembers } from '../../hooks/useTeamMembers';
import {
  type AdminUserRecord,
  getPharmaRoleMeta,
  normalizePharmaRole,
} from '../../lib/adminGovernance';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import Spinner from '../ui/Spinner';

interface AcquisitionTargetsTabProps {
  users?: AdminUserRecord[];
  onAuditLog?: (entry: {
    actionTitle: string;
    targetRecord: string;
    details: string;
    severity?: 'info' | 'warning' | 'critical';
  }) => void;
}

const WORKING_DAYS_PER_MONTH = 26;

function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

export const AcquisitionTargetsTab: React.FC<AcquisitionTargetsTabProps> = ({
  users,
  onAuditLog,
}) => {
  const { isDemoMode } = useApp();
  const { acquisitionTargets, upsertExecutiveTarget } = useLeads();
  const { members } = useTeamMembers({ isDemoMode });
  const { addToast } = useToast();

  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const [monthKey, setMonthKey] = useState<string>(currentMonthKey);
  const [drafts, setDrafts] = useState<Record<string, { revenue: string; conversions: string }>>(
    {},
  );
  const [savingExec, setSavingExec] = useState<string | null>(null);
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [savedExec, setSavedExec] = useState<string | null>(null);
  const [uniformRev, setUniformRev] = useState('500000');
  const [uniformConv, setUniformConv] = useState('4');

  // Pull real active team members (never empty hardcoded LEAD_EXECUTIVES)
  const teamRoster = useMemo(() => {
    if (users && users.length > 0) {
      const active = users.filter((u) => u.status === 'approved');
      if (active.length > 0) {
        return active.map((u) => ({
          id: u.user_id || u.id,
          name: (u.name && u.name.trim()) || u.email.split('@')[0] || 'Executive',
          email: u.email,
          roleLabel: getPharmaRoleMeta(u.enterpriseRole).shortLabel,
        }));
      }
    }
    return members
      .filter((m) => m.isActive)
      .map((m) => ({
        id: m.userId,
        name: m.displayName || m.email.split('@')[0] || 'Executive',
        email: m.email,
        roleLabel: getPharmaRoleMeta(
          normalizePharmaRole(m.enterpriseRole, m.role, m.email),
        ).shortLabel,
      }));
  }, [users, members]);

  const rows = useMemo(() => {
    return teamRoster.map((exec) => {
      const match = acquisitionTargets.find(
        (t) =>
          t.monthKey === monthKey &&
          (t.executiveName.toLowerCase() === exec.name.toLowerCase() ||
            t.executiveName.toLowerCase() === exec.email.toLowerCase()),
      );
      const fallback = acquisitionTargets.find(
        (t) =>
          t.executiveName.toLowerCase() === exec.name.toLowerCase() ||
          t.executiveName.toLowerCase() === exec.email.toLowerCase(),
      );
      const rev = drafts[exec.id]?.revenue ?? String(match?.targetRevenue ?? fallback?.targetRevenue ?? 0);
      const conv =
        drafts[exec.id]?.conversions ??
        String(match?.targetConversions ?? fallback?.targetConversions ?? 0);
      const revNum = Math.max(0, Number(rev) || 0);
      const convNum = Math.max(0, Math.round(Number(conv) || 0));
      return {
        ...exec,
        revenue: rev,
        conversions: conv,
        revNum,
        convNum,
        dailyAsk: revNum / WORKING_DAYS_PER_MONTH,
        avgDealSize: convNum > 0 ? revNum / convNum : 0,
        hasStoredForMonth: Boolean(match),
      };
    });
  }, [teamRoster, acquisitionTargets, monthKey, drafts]);

  const totalTeamRevenue = useMemo(
    () => rows.reduce((sum, r) => sum + r.revNum, 0),
    [rows],
  );
  const totalTeamConversions = useMemo(
    () => rows.reduce((sum, r) => sum + r.convNum, 0),
    [rows],
  );
  const configuredCount = useMemo(
    () => rows.filter((r) => r.revNum > 0 || r.convNum > 0).length,
    [rows],
  );

  const handleApplyUniform = () => {
    const revClean = String(Math.max(0, Number(uniformRev) || 0));
    const convClean = String(Math.max(0, Math.round(Number(uniformConv) || 0)));
    const next: Record<string, { revenue: string; conversions: string }> = {};
    for (const r of teamRoster) {
      next[r.id] = { revenue: revClean, conversions: convClean };
    }
    setDrafts(next);
    addToast('Applied uniform quota draft — click Save All to persist.', 'info');
  };

  const handleCopyPreviousMonth = () => {
    const prevKey = getPreviousMonthKey(monthKey);
    const next: Record<string, { revenue: string; conversions: string }> = {};
    let copied = 0;
    for (const exec of teamRoster) {
      const prevMatch = acquisitionTargets.find(
        (t) =>
          t.monthKey === prevKey &&
          (t.executiveName.toLowerCase() === exec.name.toLowerCase() ||
            t.executiveName.toLowerCase() === exec.email.toLowerCase()),
      );
      if (prevMatch) {
        next[exec.id] = {
          revenue: String(prevMatch.targetRevenue),
          conversions: String(prevMatch.targetConversions),
        };
        copied += 1;
      }
    }
    if (copied === 0) {
      addToast(`No saved quotas found for ${prevKey}.`, 'info');
      return;
    }
    setDrafts((prev) => ({ ...prev, ...next }));
    addToast(`Copied ${copied} target(s) from ${prevKey} into draft.`, 'success');
  };

  const handleSave = async (row: (typeof rows)[number]) => {
    setSavingExec(row.id);
    try {
      await upsertExecutiveTarget({
        monthKey,
        executiveName: row.name,
        targetRevenue: row.revNum,
        targetConversions: row.convNum,
      });
      setSavedExec(row.id);
      setTimeout(() => setSavedExec((prev) => (prev === row.id ? null : prev)), 1800);
      addToast(
        `Saved ${monthKey} target for ${row.name}: ${formatINR(row.revNum)} / ${row.convNum} parties.`,
        'success',
      );
      onAuditLog?.({
        actionTitle: 'Updated Acquisition Quota',
        targetRecord: `${row.name} (${monthKey})`,
        details: `Set monthly revenue target to ${formatINR(row.revNum)} and partner conversion quota to ${row.convNum}.`,
        severity: 'info',
      });
    } catch (err: any) {
      addToast(err?.message || 'Failed to save acquisition target', 'error');
    } finally {
      setSavingExec(null);
    }
  };

  const handleSaveAll = async () => {
    if (rows.length === 0) return;
    setIsSavingAll(true);
    try {
      for (const row of rows) {
        await upsertExecutiveTarget({
          monthKey,
          executiveName: row.name,
          targetRevenue: row.revNum,
          targetConversions: row.convNum,
        });
      }
      addToast(`Saved ${monthKey} quotas for all ${rows.length} active team members.`, 'success');
      onAuditLog?.({
        actionTitle: 'Bulk Updated Acquisition Quotas',
        targetRecord: `${rows.length} seats (${monthKey})`,
        details: `Team combined goal set to ${formatINR(totalTeamRevenue)} / ${totalTeamConversions} new partners.`,
        severity: 'info',
      });
    } catch (err: any) {
      addToast(err?.message || 'Failed to save all targets', 'error');
    } finally {
      setIsSavingAll(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Month Selector */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Target className="size-4 text-[#0F1E3D] dark:text-indigo-400" />
              Executive Monthly Acquisition Quotas
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Synced live from active team seats. Powers Acquisition Command KPIs, daily ask rates ({WORKING_DAYS_PER_MONTH} working days) &amp; leaderboards.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground">
              <Calendar className="size-3.5 text-muted-foreground" />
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
            <button
              type="button"
              onClick={handleCopyPreviousMonth}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              <Copy className="size-3" />
              Copy Prior Month
            </button>
            <button
              type="button"
              disabled={isSavingAll || rows.length === 0}
              onClick={() => void handleSaveAll()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-3.5 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-45 cursor-pointer"
            >
              {isSavingAll ? <Spinner className="size-3.5" /> : <Save className="size-3.5" />}
              Save All Quotas
            </button>
          </div>
        </div>

        {/* Summary Mini-KPI Strip */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Team Revenue Goal
            </p>
            <p className="mt-0.5 text-lg font-bold text-foreground tabular-nums">
              {formatLakhs(totalTeamRevenue)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              New Partners Goal
            </p>
            <p className="mt-0.5 text-lg font-bold text-foreground tabular-nums">
              {totalTeamConversions}{' '}
              <span className="text-xs font-medium text-muted-foreground">parties</span>
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Team Daily Ask (26d)
            </p>
            <p className="mt-0.5 text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {formatINR(Math.round(totalTeamRevenue / WORKING_DAYS_PER_MONTH))}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Configured Seats
            </p>
            <p className="mt-0.5 text-lg font-bold text-foreground tabular-nums">
              {configuredCount}
              <span className="text-xs font-medium text-muted-foreground"> / {rows.length} active</span>
            </p>
          </div>
        </div>

        {/* Uniform Quick-Fill Bar */}
        {rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-muted-foreground">
              <Sparkles className="size-3.5 text-amber-500" />
              Quick Fill All Active Seats:
            </span>
            <input
              type="number"
              min={0}
              step={25000}
              value={uniformRev}
              onChange={(e) => setUniformRev(e.target.value)}
              aria-label="Uniform revenue target in INR"
              className="h-7 w-28 rounded border border-border bg-card px-2 font-mono text-xs text-foreground"
            />
            <span className="text-muted-foreground">₹ ·</span>
            <input
              type="number"
              min={0}
              max={100}
              value={uniformConv}
              onChange={(e) => setUniformConv(e.target.value)}
              aria-label="Uniform partner conversion quota"
              className="h-7 w-16 rounded border border-border bg-card px-2 font-mono text-xs text-foreground"
            />
            <span className="text-muted-foreground">parties</span>
            <button
              type="button"
              onClick={handleApplyUniform}
              className="ml-auto rounded-md border border-border bg-muted px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-accent cursor-pointer"
            >
              Apply to Draft
            </button>
          </div>
        )}
      </div>

      {/* Executive Cards */}
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
          <Users className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
          <h4 className="text-sm font-semibold text-foreground">No active team seats found</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Approve or add active executives in Team &amp; Access to assign monthly acquisition quotas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => {
            const isSaving = savingExec === row.id;
            const justSaved = savedExec === row.id;
            const initials = row.name
              .split(/\s+/)
              .map((s) => s[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();

            return (
              <div
                key={row.id}
                className="flex flex-col justify-between space-y-4 rounded-xl border border-border bg-card p-4 shadow-xs"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#0F1E3D] text-[11px] font-bold text-white dark:bg-indigo-600">
                        {initials}
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-foreground">{row.name}</h3>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {row.roleLabel} · {row.email}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                        row.hasStoredForMonth
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {row.hasStoredForMonth ? 'Saved' : 'Draft'}
                    </span>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="mb-1 flex items-center justify-between font-semibold text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <IndianRupee className="size-3" /> Monthly Revenue Target (₹)
                        </span>
                        <span className="font-mono font-bold text-foreground tabular-nums">
                          {formatLakhs(row.revNum)}
                        </span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={25000}
                        value={row.revenue}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [row.id]: { revenue: e.target.value, conversions: row.conversions },
                          }))
                        }
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm font-semibold text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="mb-1 flex items-center justify-between font-semibold text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Users className="size-3" /> New Partner Conversions
                        </span>
                        <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          Avg {formatLakhs(row.avgDealSize)} / party
                        </span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={row.conversions}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [row.id]: { revenue: row.revenue, conversions: e.target.value },
                          }))
                        }
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm font-semibold text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-border bg-muted/35 px-3 py-2 text-[11px]">
                      <span className="text-muted-foreground">Daily Ask Rate (26d)</span>
                      <span className="font-mono font-bold text-foreground tabular-nums">
                        {formatINR(Math.round(row.dailyAsk))}/day
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSave(row)}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F1E3D] px-4 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? (
                    <Spinner className="size-3.5" />
                  ) : justSaved ? (
                    <Check className="size-3.5 text-emerald-300" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  {justSaved ? 'Quota Saved' : `Save ${row.name} Target`}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
