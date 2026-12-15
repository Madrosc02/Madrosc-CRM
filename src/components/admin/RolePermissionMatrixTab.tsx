import React, { useState } from 'react';
import { Lock, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import {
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
  onSaveMatrix: (nextMatrix: RolePermissionMatrix) => Promise<void>;
}

export const RolePermissionMatrixTab: React.FC<RolePermissionMatrixTabProps> = ({
  matrix,
  onSaveMatrix,
}) => {
  const [draft, setDraft] = useState<RolePermissionMatrix>(matrix);
  const [dirty, setDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const toggleCell = (roleId: PharmaRoleId, permKey: PermissionKey) => {
    if (roleId === 'super_admin') return; // Super Admin retains full governance lock
    setDraft((prev) => ({
      ...prev,
      [roleId]: {
        ...prev[roleId],
        [permKey]: !prev[roleId][permKey],
      },
    }));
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

  const handleResetDefaults = () => {
    setDraft(DEFAULT_ROLE_PERMISSION_MATRIX);
    setDirty(true);
  };

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
            <ShieldCheck className="h-4 w-4 text-indigo-500" />
            Interactive Pharma RBAC Permission Matrix
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Configure commercial, pricing floor, GST ledger, and monopoly territory guardrails per role.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restore Pharma Defaults
          </button>
          <button
            type="button"
            disabled={!dirty || isSaving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Spinner className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            Save Permission Matrix
          </button>
        </div>
      </div>

      {/* Role Cards Summary */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {PHARMA_ROLES.map((role) => (
          <div key={role.id} className="rounded-xl border border-border bg-card p-3.5 shadow-sm">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${role.badgeClass}`}
            >
              {role.label}
            </span>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{role.description}</p>
          </div>
        ))}
      </div>

      {/* Matrix Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/50">
              <tr>
                <th className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Capability / Governance Control
                </th>
                {PHARMA_ROLES.map((role) => (
                  <th
                    key={role.id}
                    className="px-4 py-3.5 text-center text-xs font-semibold uppercase tracking-wider text-foreground"
                  >
                    <div className="flex flex-col items-center gap-1">
                      <span>{role.shortLabel}</span>
                      {role.id === 'super_admin' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium normal-case text-purple-600 dark:text-purple-400">
                          <Lock className="h-2.5 w-2.5" /> Immutable Root
                        </span>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {PERMISSION_DEFINITIONS.map((perm) => (
                <tr key={perm.key} className="transition-colors hover:bg-muted/30">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">{perm.label}</span>
                      <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {perm.riskTag}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{perm.description}</p>
                  </td>
                  {PHARMA_ROLES.map((role) => {
                    const enabled = Boolean(draft[role.id]?.[perm.key]);
                    const locked = role.id === 'super_admin';
                    return (
                      <td key={role.id} className="px-4 py-4 text-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`${perm.label} for ${role.label}`}
                          disabled={locked}
                          onClick={() => toggleCell(role.id, perm.key)}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                            enabled
                              ? 'border-indigo-600 bg-indigo-600'
                              : 'border-border bg-muted'
                          } ${locked ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                              enabled ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
