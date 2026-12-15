import React from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  ShieldCheck,
  Users,
} from 'lucide-react';

interface AdminKpiStripProps {
  activeSeats: number;
  totalSeats: number;
  pendingUsersCount: number;
  pendingApprovalsCount: number;
  csvExports7d: number;
  securityScore: number;
  ownerProtected: boolean;
  hasRecentBackup: boolean;
  onJumpToApprovals: () => void;
  onJumpToCsvAudit: () => void;
  onJumpToSecurity: () => void;
}

export const AdminKpiStrip: React.FC<AdminKpiStripProps> = ({
  activeSeats,
  totalSeats,
  pendingUsersCount,
  pendingApprovalsCount,
  csvExports7d,
  securityScore,
  ownerProtected,
  hasRecentBackup,
  onJumpToApprovals,
  onJumpToCsvAudit,
  onJumpToSecurity,
}) => {
  const totalPending = pendingApprovalsCount + pendingUsersCount;
  const scoreTone =
    securityScore >= 85
      ? 'text-emerald-600 dark:text-emerald-400'
      : securityScore >= 65
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-rose-600 dark:text-rose-400';

  const scoreBadge =
    securityScore >= 85
      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : securityScore >= 65
      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
      : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30';

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      {/* 1. Active Team Seats */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Active Team Seats
            </p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {activeSeats}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                / {totalSeats} provisioned
              </span>
            </div>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            <Users className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          <span>4-tier Pharma RBAC enforced</span>
        </div>
      </div>

      {/* 2. Pending Approvals */}
      <button
        type="button"
        onClick={onJumpToApprovals}
        className="group rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:border-amber-500/40 hover:bg-accent/30 cursor-pointer"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Pending Approvals
            </p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {totalPending}
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  totalPending > 0
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {totalPending > 0 ? 'Action Required' : 'Queue Clear'}
              </span>
            </div>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <ClipboardCheck className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground group-hover:text-foreground transition-colors">
          {pendingApprovalsCount} commercial escalations · {pendingUsersCount} seat requests
        </p>
      </button>

      {/* 3. CSV Exports (Last 7d) */}
      <button
        type="button"
        onClick={onJumpToCsvAudit}
        className="group rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:border-sky-500/40 hover:bg-accent/30 cursor-pointer"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              CSV Exports (Last 7d)
            </p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {csvExports7d}
              </span>
              <span className="text-xs text-muted-foreground">monitored pulls</span>
            </div>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <FileDown className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground group-hover:text-foreground transition-colors">
          Click to inspect immutable export trail
        </p>
      </button>

      {/* 4. Security Health Score */}
      <button
        type="button"
        onClick={onJumpToSecurity}
        className="group rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:border-emerald-500/40 hover:bg-accent/30 cursor-pointer"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Security Health Score
            </p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className={`text-2xl font-bold tracking-tight tabular-nums ${scoreTone}`}>
                {securityScore}
                <span className="text-sm font-medium text-muted-foreground">/100</span>
              </span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${scoreBadge}`}>
                {securityScore >= 85 ? 'Strong' : securityScore >= 65 ? 'Moderate' : 'Needs Hardening'}
              </span>
            </div>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground group-hover:text-foreground transition-colors">
          Owner Guard {ownerProtected ? 'ON' : 'Check'} · Backup {hasRecentBackup ? 'Verified' : 'Recommended'}
        </p>
      </button>
    </div>
  );
};
