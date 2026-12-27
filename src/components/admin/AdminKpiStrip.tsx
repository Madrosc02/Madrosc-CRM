import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileDown,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { SecurityCheckItem } from '../../lib/adminGovernance';

interface AdminKpiStripProps {
  activeSeats: number;
  totalSeats: number;
  revokedSeatsCount: number;
  pendingUsersCount: number;
  pendingApprovalsCount: number;
  csvExports7d: number;
  securityScore: number;
  securityTier: 'Strong' | 'Moderate' | 'Needs Hardening';
  securityChecks: SecurityCheckItem[];
  ownerProtected: boolean;
  hasRecentBackup: boolean;
  onJumpToApprovals: () => void;
  onJumpToCsvAudit: () => void;
  onJumpToSecurity: () => void;
  onJumpToTab: (tab: 'team' | 'approvals' | 'security') => void;
}

export const AdminKpiStrip: React.FC<AdminKpiStripProps> = ({
  activeSeats,
  totalSeats,
  revokedSeatsCount,
  pendingUsersCount,
  pendingApprovalsCount,
  csvExports7d,
  securityScore,
  securityTier,
  securityChecks,
  ownerProtected,
  hasRecentBackup,
  onJumpToApprovals,
  onJumpToCsvAudit,
  onJumpToSecurity,
  onJumpToTab,
}) => {
  const [showBreakdown, setShowBreakdown] = useState(false);

  const totalPending = pendingApprovalsCount + pendingUsersCount;
  const failedChecks = securityChecks.filter((c) => !c.passed);

  const scoreTone =
    securityScore >= 85
      ? 'text-emerald-600 dark:text-emerald-400'
      : securityScore >= 65
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-rose-600 dark:text-rose-400';

  const scoreAccent =
    securityScore >= 85
      ? 'border-t-emerald-500'
      : securityScore >= 65
      ? 'border-t-amber-500'
      : 'border-t-rose-500';

  const scoreBadge =
    securityScore >= 85
      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : securityScore >= 65
      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
      : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30';

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Active Team Seats */}
        <button
          type="button"
          onClick={() => onJumpToTab('team')}
          className="group rounded-xl border border-border border-t-2 border-t-[#0F1E3D] dark:border-t-indigo-400 bg-card p-3.5 text-left shadow-xs transition-colors hover:bg-muted/30 cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                Active Team Seats
              </p>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {activeSeats}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  / {totalSeats} provisioned
                </span>
              </div>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-[#0F1E3D] dark:bg-slate-800 dark:text-slate-200">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span className="truncate tabular-nums">
              {revokedSeatsCount > 0 ? `${revokedSeatsCount} revoked · ` : ''}
              4-tier RBAC enforced
            </span>
          </div>
        </button>

        {/* 2. Pending Approvals */}
        <button
          type="button"
          onClick={onJumpToApprovals}
          className={`group rounded-xl border border-border border-t-2 bg-card p-3.5 text-left shadow-xs transition-colors hover:bg-muted/30 cursor-pointer ${
            totalPending > 0 ? 'border-t-amber-500' : 'border-t-emerald-500'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                Pending Approvals
              </p>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {totalPending}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                    totalPending > 0
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {totalPending > 0 ? 'Action Required' : 'Queue Clear'}
                </span>
              </div>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <ClipboardCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-muted-foreground group-hover:text-foreground transition-colors tabular-nums truncate">
            {pendingApprovalsCount} commercial · {pendingUsersCount} seat request{pendingUsersCount === 1 ? '' : 's'}
          </p>
        </button>

        {/* 3. CSV Exports (Last 7d) */}
        <button
          type="button"
          onClick={onJumpToCsvAudit}
          className="group rounded-xl border border-border border-t-2 border-t-sky-500 bg-card p-3.5 text-left shadow-xs transition-colors hover:bg-muted/30 cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                CSV Exports (7d)
              </p>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {csvExports7d}
                </span>
                <span className="text-xs text-muted-foreground">monitored pulls</span>
              </div>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <FileDown className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-muted-foreground group-hover:text-foreground transition-colors truncate">
            Inspect immutable export trail &rarr;
          </p>
        </button>

        {/* 4. Security Health Score (Expandable Breakdown) */}
        <button
          type="button"
          onClick={() => setShowBreakdown((prev) => !prev)}
          aria-expanded={showBreakdown}
          className={`group rounded-xl border border-border border-t-2 ${scoreAccent} bg-card p-3.5 text-left shadow-xs transition-colors hover:bg-muted/30 cursor-pointer`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                Security Health Score
              </p>
              <div className="mt-1 flex items-center gap-2">
                <span className={`text-2xl font-bold tracking-tight tabular-nums ${scoreTone}`}>
                  {securityScore}
                  <span className="text-sm font-medium text-muted-foreground">/100</span>
                </span>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${scoreBadge}`}>
                  {securityTier}
                </span>
              </div>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-1 text-[11px] text-muted-foreground group-hover:text-foreground transition-colors">
            <span className="truncate">
              {failedChecks.length > 0
                ? `${failedChecks.length} item${failedChecks.length === 1 ? '' : 's'} to reach 100`
                : `Owner ${ownerProtected ? 'ON' : 'Check'} · Backup ${hasRecentBackup ? 'OK' : 'Due'}`}
            </span>
            <span className="inline-flex items-center gap-0.5 font-semibold shrink-0 text-[#0F1E3D] dark:text-indigo-300">
              {showBreakdown ? 'Hide' : 'Details'}
              {showBreakdown ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </span>
          </div>
        </button>
      </div>

      {/* Expandable Security Posture Breakdown */}
      {showBreakdown && (
        <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                Security Posture Breakdown ({securityScore}/100 · {securityTier})
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Base 55 pts cover active Supabase RLS, trade-secret firewall &amp; audit trail. Remaining 45 pts are verified live below.
              </p>
            </div>
            <button
              type="button"
              onClick={onJumpToSecurity}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Open Data Vault
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {securityChecks.map((check) => (
              <div
                key={check.id}
                className={`flex flex-col justify-between rounded-lg border p-2.5 text-xs ${
                  check.passed
                    ? 'border-emerald-500/25 bg-emerald-50/50 dark:bg-emerald-950/20'
                    : 'border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 font-semibold text-foreground leading-tight">
                      {check.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      )}
                      {check.label}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] font-bold tabular-nums text-muted-foreground">
                      +{check.earned}/{check.max}
                    </span>
                  </div>
                  <p className="text-[10.5px] leading-snug text-muted-foreground">{check.detail}</p>
                </div>
                {!check.passed && check.targetTab && check.actionLabel && (
                  <button
                    type="button"
                    onClick={() => onJumpToTab(check.targetTab!)}
                    className="mt-2 inline-flex items-center gap-1 self-start text-[10.5px] font-semibold text-[#0F1E3D] hover:underline dark:text-indigo-300 cursor-pointer"
                  >
                    {check.actionLabel}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
