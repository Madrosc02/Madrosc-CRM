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

  // Active Sessions State
  const [isSigningOutOthers, setIsSigningOutOthers] = useState(false);

  // Backup & Purge State
  const [isBackingUpJson, setIsBackingUpJson] = useState(false);
  const [isBackingUpCsv, setIsBackingUpCsv] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteAckChecked, setDeleteAckChecked] = useState(false);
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

    if (
      !window.confirm(
        `FINAL CONFIRMATION: Permanently delete all ${customersCount} franchise client records? Make sure you have downloaded a Workspace Backup first. This cannot be undone.`,
      )
    ) {
      return;
    }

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

  const barColors = [
    'bg-rose-500',
    'bg-amber-500',
    'bg-sky-500',
    'bg-emerald-500',
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Password Hardening Card */}
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border bg-muted/40 px-6 py-4">
            <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
              <KeyRound className="h-4 w-4 text-indigo-500" />
              Enterprise Password Hardening
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Minimum 8 characters with uppercase, numeric, and special character complexity enforced.
            </p>
          </div>

          <form onSubmit={handlePasswordSubmit} className="space-y-4 p-6">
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
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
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
                  className="w-full rounded-lg border border-border bg-background pl-3 pr-10 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  title={showNewPassword ? 'Hide new password' : 'Show new password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {/* Visual Strength Indicator */}
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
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
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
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
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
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
                  className="w-full rounded-lg border border-border bg-background pl-3 pr-10 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isChangingPassword}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {isChangingPassword ? <Spinner className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
              Update Password
            </button>
          </form>
        </div>

        {/* Active Sessions Card */}
        <div className="flex flex-col justify-between overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <div>
            <div className="border-b border-border bg-muted/40 px-6 py-4">
              <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
                <Laptop className="h-4 w-4 text-emerald-500" />
                Active Sessions & Device Control
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Monitor your authenticated governance session and revoke stale browser logins remotely.
              </p>
            </div>

            <div className="space-y-4 p-6">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-foreground">{deviceLabel}</span>
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        This Device
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Account: <strong className="text-foreground">{currentUser?.email || '—'}</strong>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Token Refresh Window: <strong className="text-foreground">{sessionExpiry}</strong>
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 text-emerald-500 shrink-0" />
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
                Signing out all other devices immediately invalidates refresh tokens across laptops,
                tablets, and mobile phones while keeping this active administrative session online.
              </div>
            </div>
          </div>

          <div className="border-t border-border bg-muted/30 px-6 py-4">
            <button
              type="button"
              disabled={isSigningOutOthers}
              onClick={() => void handleSignOutOthers()}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm font-semibold text-amber-800 transition-colors hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300 cursor-pointer"
            >
              {isSigningOutOthers ? (
                <Spinner className="h-4 w-4" />
              ) : (
                <LogOut className="h-4 w-4" />
              )}
              Sign Out All Other Devices
            </button>
          </div>
        </div>
      </div>

      {/* Backup-Protected Danger Zone */}
      <div className="overflow-hidden rounded-xl border border-rose-500/30 bg-card shadow-sm">
        <div className="border-b border-rose-500/25 bg-rose-500/10 px-6 py-4">
          <h3 className="flex items-center gap-2 text-base font-bold text-rose-700 dark:text-rose-300">
            <AlertTriangle className="h-4 w-4" />
            Danger Zone: Backup & Bulk Client Data Management
          </h3>
          <p className="mt-1 text-xs text-rose-700/80 dark:text-rose-300/80">
            Managing {customersCount} franchise partners, {productsCount} SKUs, and {invoicesCount}{' '}
            tax invoices. Always download a verified workspace backup before performing bulk purges.
          </p>
        </div>

        <div className="space-y-6 p-6">
          {/* Mandatory Backup Pre-Flight Box right above Danger Control */}
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <DatabaseBackup className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <h4 className="text-sm font-bold text-foreground">
                    Download Full Workspace Backup (JSON / CSV)
                  </h4>
                </div>
                <p className="text-xs text-muted-foreground">
                  Snapshot all client master records, GST/DL compliance dates, product COGS/PTR,
                  invoices, payments, quotes, settings, and RBAC audit logs.
                </p>
                <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                  Last Verified Backup:{' '}
                  {lastBackupAt
                    ? new Date(lastBackupAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Not taken in this browser yet'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={isBackingUpJson}
                  onClick={() => void handleJsonBackup()}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {isBackingUpJson ? (
                    <Spinner className="h-4 w-4" />
                  ) : (
                    <DatabaseBackup className="h-4 w-4" />
                  )}
                  Download Full Workspace Backup (JSON)
                </button>

                <button
                  type="button"
                  disabled={isBackingUpCsv}
                  onClick={() => void handleCsvBackup()}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
                >
                  {isBackingUpCsv ? (
                    <Spinner className="h-4 w-4" />
                  ) : (
                    <FileDown className="h-4 w-4" />
                  )}
                  Export Clients Backup (CSV)
                </button>
              </div>
            </div>
          </div>

          {/* Destructive Purge Control */}
          <form onSubmit={handleDeleteSubmit} className="max-w-xl space-y-4">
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
                onChange={(e) => setDeleteAckChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-rose-400 text-rose-600 focus:ring-rose-500"
              />
              <span>
                I understand this will permanently purge all franchise client records, associated
                tasks, remarks, and ledgers in the active Supabase workspace.
              </span>
            </label>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Type{' '}
                <code className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-rose-700 dark:text-rose-300">
                  DELETE ALL CLIENTS
                </code>{' '}
                to confirm
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE ALL CLIENTS"
                className="w-full rounded-lg border border-rose-500/30 bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <button
              type="submit"
              disabled={
                isDeletingAllClients ||
                !deleteAckChecked ||
                deleteConfirmText.trim() !== 'DELETE ALL CLIENTS'
              }
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              {isDeletingAllClients ? (
                <>
                  <Spinner className="h-4 w-4" /> Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4" /> Delete All Clients ({customersCount})
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
