import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Lock,
  RotateCcw,
  Save,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  type AdminUserRecord,
  DEFAULT_ROLE_PERMISSION_MATRIX,
  PERMISSION_DEFINITIONS,
  type PermissionKey,
  PHARMA_ROLES,
  type PharmaRoleId,
  type RolePermissionMatrix,
} from '../../lib/adminGovernance';
import Spinner from '../ui/Spinner';

interface RolePermissionMatrixTabProps {
  matrix: RolePermissionMatrix;
  users?: AdminUserRecord[];
  onSaveMatrix: (nextMatrix: RolePermissionMatrix) => Promise<void>;
}

const STRICT_LOCKDOWN_PRESET: RolePermissionMatrix = {
  super_admin: { ...DEFAULT_ROLE_PERMISSION_MATRIX.super_admin },
  sales_manager: {
    viewCogsAndMargin: false,
    bulkExportCsv: false,
    overrideMarginFloors: true,
    lockMonopolyDistricts: true,
    editDeleteInvoices: false,
    manageSystemSettings: false,
  },
  inside_sales_executive: {
    viewCogsAndMargin: false,
    bulkExportCsv: false,
    overrideMarginFloors: false,
    lockMonopolyDistricts: false,
    editDeleteInvoices: false,
    manageSystemSettings: false,
  },
  accounts_compliance: {
    viewCogsAndMargin: false,
    bulkExportCsv: true,
    overrideMarginFloors: false,
    lockMonopolyDistricts: false,
    editDeleteInvoices: true,
    manageSystemSettings: false,
  },
};

const HIGH_RISK_KEYS = new Set<PermissionKey>([
  'viewCogsAndMargin',
  'bulkExportCsv',
  'editDeleteInvoices',
  'manageSystemSettings',
]);

export const RolePermissionMatrixTab: React.FC<RolePermissionMatrixTabProps> = ({
  matrix,
  users = [],
  onSaveMatrix,
}) => {
  const [draft, setDraft] = useState<RolePermissionMatrix>(matrix);
  const [dirty, setDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Keep draft synchronized with remote matrix reloads when user has no unsaved edits
  useEffect(() => {
    if (!dirty) {
      setDraft(matrix);
    }
  }, [matrix, dirty]);

  const activeSeatCounts = useMemo(() => {
    const counts: Record<PharmaRoleId, number> = {
      super_admin: 0,
      sales_manager: 0,
      inside_sales_executive: 0,
      accounts_compliance: 0,
    };
    for (const u of users) {
      if (u.status === 'approved' && u.enterpriseRole in counts) {
        counts[u.enterpriseRole] += 1;
      }
    }
    return counts;
  }, [users]);

  const changedCount = useMemo(() => {
    let diff = 0;
    for (const role of PHARMA_ROLES) {
      for (const perm of PERMISSION_DEFINITIONS) {
        if (Boolean(draft[role.id]?.[perm.key]) !== Boolean(matrix[role.id]?.[perm.key])) {
          diff += 1;
        }
      }
    }
    return diff;
  }, [draft, matrix]);

  const elevatedWarnings = useMemo(() => {
    const warnings: string[] = [];
    if (draft.inside_sales_executive?.bulkExportCsv) {
      warnings.push('Inside-Sales Executives can bulk export CSVs (data-exfil risk).');
    }
    if (draft.inside_sales_executive?.viewCogsAndMargin) {
      warnings.push('Inside-Sales Executives can view COGS & net margins (trade-secret risk).');
    }
    if (draft.inside_sales_executive?.manageSystemSettings) {
      warnings.push('Inside-Sales Executives can modify system settings.');
    }
    const blankRoles = PHARMA_ROLES.filter(
      (r) =>
        r.id !== 'super_admin' &&
        PERMISSION_DEFINITIONS.every((p) => !draft[r.id]?.[p.key]),
    );
    if (blankRoles.length > 0) {
      warnings.push(
        `Zero permissions enabled for: ${blankRoles.map((r) => r.shortLabel).join(', ')}.`,
      );
    }
    return warnings;
  }, [draft]);

  const toggleCell = (roleId: PharmaRoleId, permKey: PermissionKey) => {
    if (roleId === 'super_admin') return;
    setDraft((prev) => ({
      ...prev,
      [roleId]: {
        ...prev[roleId],
        [permKey]: !prev[roleId][permKey],
      },
    }));
    setDirty(true);
  };

  const applyPreset = (preset: RolePermissionMatrix) => {
    setDraft(preset);
    setDirty(true);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSaveMatrix(draft);
      setDirty(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscard = () => {
    setDraft(matrix);
    setDirty(false);
  };

  return (
    <div className="space-y-4">
      {/* Unified Header + Preset Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <ShieldCheck className="h-4 w-4 text-[#0F1E3D] dark:text-indigo-400" />
              Interactive Pharma RBAC Permission Matrix
            </h3>
            {changedCount > 0 && (
              <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                {changedCount} unsaved change{changedCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Commercial, pricing floor, GST ledger &amp; monopoly guardrails synced to Supabase per role.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applyPreset(STRICT_LOCKDOWN_PRESET)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
            title="Keep COGS & CSV exports restricted to Super Admin / Accounts only"
          >
            <Lock className="h-3 w-3" />
            Strict Preset
          </button>
          <button
            type="button"
            onClick={() => applyPreset(DEFAULT_ROLE_PERMISSION_MATRIX)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Pharma Defaults
          </button>
          {dirty && (
            <button
              type="button"
              onClick={handleDiscard}
              className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            >
              Discard
            </button>
          )}
          <button
            type="button"
            disabled={!dirty || isSaving}
            onClick={() => void handleSave()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-45 cursor-pointer"
          >
            {isSaving ? <Spinner className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            Save Matrix
          </button>
        </div>
      </div>

      {/* Live Risk Advisory Strip */}
      {elevatedWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-50/75 px-4 py-2.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-0.5">
            <span className="font-bold">Governance Advisory:</span>{' '}
            <span>{elevatedWarnings.join(' · ')}</span>
          </div>
        </div>
      )}

      {/* Matrix Table with Integrated Role Seat & Coverage Headers */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <tr>
                <th className="min-w-[290px] px-5 py-3 text-[10.5px] font-bold uppercase tracking-wider">
                  Capability / Governance Control
                </th>
                {PHARMA_ROLES.map((role) => {
                  const enabledCount = PERMISSION_DEFINITIONS.filter((p) =>
                    Boolean(draft[role.id]?.[p.key]),
                  ).length;
                  const seats = activeSeatCounts[role.id];
                  return (
                    <th
                      key={role.id}
                      title={role.description}
                      className="w-[155px] px-3 py-3 text-center align-top"
                    >
                      <div className="flex flex-col items-center gap-1">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider whitespace-nowrap">
                          {role.shortLabel}
                        </span>
                        <div className="flex items-center gap-1 text-[10px] font-semibold normal-case">
                          <span
                            className={`rounded-full px-1.5 py-0.5 tabular-nums ${
                              enabledCount === 0
                                ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                                : 'bg-white/80 text-[#0F1E3D] dark:bg-slate-700 dark:text-slate-100'
                            }`}
                          >
                            {enabledCount}/{PERMISSION_DEFINITIONS.length} on
                          </span>
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-200/80 px-1.5 py-0.5 text-slate-600 dark:bg-slate-700/80 dark:text-slate-300 tabular-nums">
                            <Users className="h-2.5 w-2.5" />
                            {seats}
                          </span>
                        </div>
                        {role.id === 'super_admin' && (
                          <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold normal-case text-purple-700 dark:text-purple-300">
                            <Lock className="h-2.5 w-2.5" /> Immutable Root
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {PERMISSION_DEFINITIONS.map((perm) => {
                const isHighRisk = HIGH_RISK_KEYS.has(perm.key);
                return (
                  <tr key={perm.key} className="transition-colors hover:bg-muted/30">
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-foreground">
                          {perm.label}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide ${
                            isHighRisk
                              ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                              : 'border-border bg-muted text-muted-foreground'
                          }`}
                        >
                          {perm.riskTag}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{perm.description}</p>
                    </td>
                    {PHARMA_ROLES.map((role) => {
                      const enabled = Boolean(draft[role.id]?.[perm.key]);
                      const orig = Boolean(matrix[role.id]?.[perm.key]);
                      const modified = enabled !== orig;
                      const locked = role.id === 'super_admin';
                      const warnCell = !locked && enabled && isHighRisk && role.id === 'inside_sales_executive';
                      return (
                        <td
                          key={role.id}
                          className={`px-3 py-3.5 text-center transition-colors ${
                            modified ? 'bg-amber-50/60 dark:bg-amber-950/20' : ''
                          }`}
                        >
                          <div className="flex flex-col items-center gap-1">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={enabled}
                              aria-label={`${perm.label} for ${role.label}`}
                              disabled={locked}
                              onClick={() => toggleCell(role.id, perm.key)}
                              className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full border transition-colors ${
                                enabled
                                  ? warnCell
                                    ? 'border-amber-600 bg-amber-500'
                                    : locked
                                    ? 'border-[#0F1E3D]/70 bg-[#0F1E3D]/75 dark:border-indigo-500 dark:bg-indigo-600'
                                    : 'border-[#0F1E3D] bg-[#0F1E3D] dark:border-emerald-500 dark:bg-emerald-600'
                                  : 'border-slate-300 bg-slate-200 dark:border-slate-600 dark:bg-slate-700'
                              } ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                  enabled ? 'translate-x-5' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                            {modified && (
                              <span className="text-[9.5px] font-bold text-amber-700 dark:text-amber-300">
                                {enabled ? 'Will Allow' : 'Will Block'}
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
