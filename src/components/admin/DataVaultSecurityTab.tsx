import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Laptop,
  LogOut,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { Session, User } from '@supabase/supabase-js';
import { evaluatePasswordStrength } from '../../lib/adminGovernance';
import Spinner from '../ui/Spinner';

interface DataVaultSecurityTabProps {
  currentUser: User | null;
  session: Session | null;
  customersCount: number;
  productsCount: number;
  invoicesCount: number;
  lastBackupAt: string | null;
  onChangePassword: (newPassword: string) => Promise<void>;
  onSignOutOtherDevices: () => Promise<void>;
  onDownloadJsonBackup: () => Promise<void>;
  onDownloadCsvBackup: () => Promise<void>;
  onDeleteAllClients: () => Promise<void>;
}

function getBrowserDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Current Web Session';
  const ua = navigator.userAgent;
  const browser = ua.includes('Edg')
    ? 'Microsoft Edge'
    : ua.includes('Chrome')
    ? 'Google Chrome'
    : ua.includes('Firefox')
    ? 'Mozilla Firefox'
    : ua.includes('Safari')
    ? 'Apple Safari'
    : 'Browser';
  const os = ua.includes('Windows')
    ? 'Windows PC'
    : ua.includes('Mac')
    ? 'macOS'
    : ua.includes('Linux')
    ? 'Linux'
    : 'Desktop';
  return `${browser} on ${os}`;
}

function generateStrongAdminPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const nums = '23456789';
  const syms = '!@#$%&*';
  const all = upper + lower + nums + syms;
  const picks = [
    upper[Math.floor(Math.random() * upper.length)],
    lower[Math.floor(Math.random() * lower.length)],
    nums[Math.floor(Math.random() * nums.length)],
    syms[Math.floor(Math.random() * syms.length)],
  ];
  for (let i = 0; i < 8; i++) {
    picks.push(all[Math.floor(Math.random() * all.length)]);
  }
  return picks.sort(() => Math.random() - 0.5).join('');
}

export const DataVaultSecurityTab: React.FC<DataVaultSecurityTabProps> = ({
  currentUser,
  session,
  customersCount,
  productsCount,
  invoicesCount,
  lastBackupAt,
  onChangePassword,
  onSignOutOtherDevices,
  onDownloadJsonBackup,
  onDownloadCsvBackup,
  onDeleteAllClients,
}) => {
  // Change Password State (min 8 chars + strength indicator)
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Active Sessions State (inline 2-click confirm)
  const [confirmSignOutOthers, setConfirmSignOutOthers] = useState(false);
  const [isSigningOutOthers, setIsSigningOutOthers] = useState(false);

  // Backup & Purge State (inline 2-click confirm — zero window.confirm)
  const [isBackingUpJson, setIsBackingUpJson] = useState(false);
  const [isBackingUpCsv, setIsBackingUpCsv] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteAckChecked, setDeleteAckChecked] = useState(false);
  const [finalPurgeArmed, setFinalPurgeArmed] = useState(false);
  const [isDeletingAllClients, setIsDeletingAllClients] = useState(false);
  const [deleteAllMsg, setDeleteAllMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const deviceLabel = useMemo(() => getBrowserDeviceLabel(), []);
  const sessionExpiry = session?.expires_at
    ? new Date(session.expires_at * 1000).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Active JWT';

  const backupRecent = Boolean(
    lastBackupAt && Date.now() - new Date(lastBackupAt).getTime() <= 14 * 24 * 3600_000,
  );

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);

    if (password.length < 8) {
      setPasswordMsg({
        type: 'error',
        text: 'Password must be at least 8 characters long.',
      });
      return;
    }
    if (!strength.checks.hasUppercase || !strength.checks.hasNumber || !strength.checks.hasSpecial) {
      setPasswordMsg({
        type: 'error',
        text: 'Include at least 1 uppercase letter, 1 number, and 1 special character.',
      });
      return;
    }
    if (password !== confirmPassword) {
      setPasswordMsg({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setIsChangingPassword(true);
    try {
      await onChangePassword(password);
      setPassword('');
      setConfirmPassword('');
      setPasswordMsg({ type: 'success', text: 'Administrator password updated securely.' });
    } catch (err: any) {
      setPasswordMsg({
        type: 'error',
        text: err?.message || 'Failed to update password.',
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleSignOutOthers = async () => {
    setConfirmSignOutOthers(false);
    setIsSigningOutOthers(true);
    try {
      await onSignOutOtherDevices();
    } finally {
      setIsSigningOutOthers(false);
    }
  };

  const handleJsonBackup = async () => {
    setIsBackingUpJson(true);
    try {
      await onDownloadJsonBackup();
    } finally {
      setIsBackingUpJson(false);
    }
  };

  const handleCsvBackup = async () => {
    setIsBackingUpCsv(true);
    try {
      await onDownloadCsvBackup();
    } finally {
      setIsBackingUpCsv(false);
    }
  };

  const handleDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteAllMsg(null);

    if (deleteConfirmText.trim() !== 'DELETE ALL CLIENTS' || !deleteAckChecked) {
      setDeleteAllMsg({
        type: 'error',
        text: 'Check the acknowledgment box and type DELETE ALL CLIENTS exactly to proceed.',
      });
      return;
    }

    if (!finalPurgeArmed) {
      setFinalPurgeArmed(true);
      return;
    }

    setFinalPurgeArmed(false);
    setIsDeletingAllClients(true);
    try {
      await onDeleteAllClients();
      setDeleteConfirmText('');
      setDeleteAckChecked(false);
      setDeleteAllMsg({
        type: 'success',
        text: 'All franchise client records have been permanently deleted.',
      });
    } catch (err: any) {
      setDeleteAllMsg({
        type: 'error',
        text: err?.message || 'Failed to delete client records.',
      });
    } finally {
      setIsDeletingAllClients(false);
    }
  };

  const barColors = ['bg-rose-500', 'bg-amber-500', 'bg-sky-500', 'bg-emerald-500'];

  return (
    <div className="space-y-5">
      {/* Row 1: Password Hardening + Active Sessions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Password Hardening Card */}
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/35 px-5 py-3.5">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <KeyRound className="h-4 w-4 text-[#0F1E3D] dark:text-indigo-400" />
                Enterprise Password Hardening
              </h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Min 8 characters with uppercase, number &amp; symbol enforced.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const pwd = generateStrongAdminPassword();
                setPassword(pwd);
                setConfirmPassword(pwd);
                setShowNewPassword(true);
                setShowConfirmPassword(true);
              }}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-amber-500" />
              Generate
            </button>
          </div>

          <form onSubmit={handlePasswordSubmit} className="space-y-4 p-5">
            {passwordMsg && (
              <div
                className={`rounded-lg border p-3 text-xs font-medium ${
                  passwordMsg.type === 'success'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                }`}
              >
                {passwordMsg.text}
              </div>
            )}

            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-lg border border-border bg-background py-2 pl-3 pr-10 font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="mt-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">Password Strength</span>
                  <span className="font-semibold text-foreground">{strength.label}</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className={`h-1.5 rounded-full transition-colors ${
                        idx < strength.score
                          ? barColors[Math.max(0, strength.score - 1)]
                          : 'bg-muted'
                      }`}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                  {[
                    { ok: strength.checks.minLength, label: '8+ characters' },
                    { ok: strength.checks.hasUppercase, label: 'Uppercase (A-Z)' },
                    { ok: strength.checks.hasNumber, label: 'Number (0-9)' },
                    { ok: strength.checks.hasSpecial, label: 'Special symbol (!@#)' },
                  ].map((rule) => (
                    <div
                      key={rule.label}
                      className={`flex items-center gap-1.5 ${
                        rule.ok
                          ? 'font-medium text-emerald-600 dark:text-emerald-400'
                          : 'text-muted-foreground'
                      }`}
                    >
                      {rule.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      )}
                      <span>{rule.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-lg border border-border bg-background py-2 pl-3 pr-10 font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isChangingPassword}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#0F1E3D] px-4 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {isChangingPassword ? <Spinner className="h-3.5 w-3.5" /> : <KeyRound className="h-3.5 w-3.5" />}
              Update Password
            </button>
          </form>
        </div>

        {/* Active Sessions Card */}
        <div className="flex flex-col justify-between overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          <div>
            <div className="border-b border-border bg-muted/35 px-5 py-3.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Laptop className="h-4 w-4 text-emerald-500" />
                Active Sessions &amp; Device Control
              </h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Monitor your current governance session &amp; revoke stale browser logins remotely.
              </p>
            </div>

            <div className="space-y-4 p-5">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">{deviceLabel}</span>
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        This Device
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Account:{' '}
                      <strong className="font-mono text-foreground">{currentUser?.email || '—'}</strong>
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Token Refresh Window: <strong className="text-foreground">{sessionExpiry}</strong>
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-500" />
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
                Signing out all other devices immediately invalidates refresh tokens across laptops,
                tablets, and phones while keeping this administrative session online.
              </div>
            </div>
          </div>

          <div className="border-t border-border bg-muted/25 px-5 py-3.5">
            {confirmSignOutOthers ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-amber-800 dark:text-amber-300">
                  Revoke all other active sessions now?
                </span>
                <button
                  type="button"
                  disabled={isSigningOutOthers}
                  onClick={() => void handleSignOutOthers()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer disabled:opacity-50"
                >
                  {isSigningOutOthers ? <Spinner className="h-3.5 w-3.5" /> : <LogOut className="h-3.5 w-3.5" />}
                  Confirm Sign Out
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSignOutOthers(false)}
                  className="h-8 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmSignOutOthers(true)}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out All Other Devices
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Calm Dedicated Workspace Backup Vault (Separated from Danger Zone!) */}
      <div className="overflow-hidden rounded-xl border border-border border-t-2 border-t-[#0F1E3D] dark:border-t-emerald-500 bg-card shadow-xs">
        <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <DatabaseBackup className="h-4 w-4 text-[#0F1E3D] dark:text-emerald-400" />
              <h3 className="text-sm font-bold text-foreground">
                Verified Workspace Backup Vault
              </h3>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  backupRecent
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                }`}
              >
                {backupRecent ? 'Backup Verified (+10 pts)' : 'Backup Due (+10 Security Score)'}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Download a full snapshot of{' '}
              <strong className="text-foreground tabular-nums">{customersCount}</strong> partners,{' '}
              <strong className="text-foreground tabular-nums">{productsCount}</strong> SKUs (cost &amp; Rate/MRP),{' '}
              <strong className="text-foreground tabular-nums">{invoicesCount}</strong> invoices, settings &amp; RBAC audit logs.
            </p>
            <p className="text-[11px] font-medium text-muted-foreground tabular-nums">
              Last Verified Backup:{' '}
              <span className="font-semibold text-foreground">
                {lastBackupAt
                  ? new Date(lastBackupAt).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Not recorded in this browser yet'}
              </span>
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBackingUpJson}
              onClick={() => void handleJsonBackup()}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#0F1E3D] px-4 text-xs font-semibold text-white shadow-xs hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {isBackingUpJson ? <Spinner className="h-3.5 w-3.5" /> : <DatabaseBackup className="h-3.5 w-3.5" />}
              Full Backup (JSON)
            </button>

            <button
              type="button"
              disabled={isBackingUpCsv}
              onClick={() => void handleCsvBackup()}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {isBackingUpCsv ? <Spinner className="h-3.5 w-3.5" /> : <FileDown className="h-3.5 w-3.5" />}
              Clients CSV
            </button>
          </div>
        </div>
      </div>

      {/* Row 3: Isolated Destructive Danger Zone (Inline 2-Click Confirm — Zero window.confirm) */}
      <div className="overflow-hidden rounded-xl border border-rose-500/35 bg-card shadow-xs">
        <div className="border-b border-rose-500/20 bg-rose-500/10 px-5 py-3.5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-rose-700 dark:text-rose-300">
            <AlertTriangle className="h-4 w-4" />
            Danger Zone: Permanent Client Master Purge
          </h3>
          <p className="mt-0.5 text-[11px] text-rose-700/85 dark:text-rose-300/85">
            Irreversible action affecting all {customersCount} franchise partner records. Always take a JSON backup above first.
          </p>
        </div>

        <form onSubmit={handleDeleteSubmit} className="max-w-xl space-y-4 p-5">
          {deleteAllMsg && (
            <div
              className={`rounded-lg border p-3 text-xs font-medium ${
                deleteAllMsg.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {deleteAllMsg.text}
            </div>
          )}

          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-foreground">
            <input
              type="checkbox"
              checked={deleteAckChecked}
              onChange={(e) => {
                setDeleteAckChecked(e.target.checked);
                setFinalPurgeArmed(false);
              }}
              className="mt-0.5 h-4 w-4 rounded border-rose-400 text-rose-600 focus:ring-rose-500"
            />
            <span>
              I understand this permanently deletes all franchise client records, associated tasks,
              remarks, and ledgers in the active Supabase workspace.
            </span>
          </label>

          <div>
            <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              Type{' '}
              <code className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-rose-700 dark:text-rose-300">
                DELETE ALL CLIENTS
              </code>{' '}
              to unlock
            </label>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => {
                setDeleteConfirmText(e.target.value);
                setFinalPurgeArmed(false);
              }}
              placeholder="DELETE ALL CLIENTS"
              className="w-full rounded-lg border border-rose-500/30 bg-background px-3 py-2 font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={
                isDeletingAllClients ||
                !deleteAckChecked ||
                deleteConfirmText.trim() !== 'DELETE ALL CLIENTS'
              }
              className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer ${
                finalPurgeArmed ? 'bg-rose-700 hover:bg-rose-800' : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {isDeletingAllClients ? (
                <>
                  <Spinner className="h-3.5 w-3.5" /> Deleting...
                </>
              ) : finalPurgeArmed ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5" /> Confirm Permanent Purge ({customersCount})
                </>
              ) : (
                <>
                  <Trash2 className="h-3.5 w-3.5" /> Delete All Clients ({customersCount})
                </>
              )}
            </button>
            {finalPurgeArmed && (
              <button
                type="button"
                onClick={() => setFinalPurgeArmed(false)}
                className="h-9 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted cursor-pointer"
              >
                Abort
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
