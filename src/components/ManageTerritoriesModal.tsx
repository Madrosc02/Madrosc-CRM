import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Lock,
  MapPin,
  Plus,
  ShieldAlert,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { Customer, CustomerTerritory, MonopolyStatus } from '../types';
import { indianStates, indianStatesAndDistricts } from '../data/indianStatesAndDistricts';
import { fetchTerritoriesForCustomer, addTerritory, deleteTerritory } from '../services/api';
import { findMonopolyDistrictConflict } from '../lib/territoryIntelligence';
import { extractOwnerTag } from '../lib/pacingAndRouting';
import { formatINR } from '../lib/currencyFormat';
import { supabase } from '../lib/supabase';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import Spinner from './ui/Spinner';

interface ManageTerritoriesModalProps {
  customer: Customer;
  isOpen: boolean;
  onClose: () => void;
  allCustomers: Customer[];
}

interface RichMonopolyConflict {
  existingClientId: string;
  existingClientName: string;
  assignedExecutive: string;
  avg6mMonthlySale: number;
  total6mSales: number;
  lastOrderDate: string | null;
  state: string;
  district: string;
}

const ManageTerritoriesModal: React.FC<ManageTerritoriesModalProps> = ({
  customer,
  isOpen,
  onClose,
  allCustomers,
}) => {
  const { isDemoMode, invoices, openDetailModal } = useApp();
  const { userRole } = useAuth();
  const { addToast } = useToast();
  const isSuperAdmin = userRole === 'admin';

  const [territories, setTerritories] = useState<CustomerTerritory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  const [newTerritory, setNewTerritory] = useState<{
    state: string;
    district: string;
    monopolyStatus: MonopolyStatus;
  }>({
    state: customer.state || '',
    district: '',
    monopolyStatus: 'Non-Monopoly',
  });
  const [districts, setDistricts] = useState<string[]>([]);
  const [selfWarning, setSelfWarning] = useState('');
  const [richConflict, setRichConflict] = useState<RichMonopolyConflict | null>(null);
  const [overrideApproved, setOverrideApproved] = useState(false);

  useEffect(() => {
    if (isOpen) {
      void loadTerritories();
      setOverrideApproved(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, customer.id]);

  useEffect(() => {
    if (newTerritory.state && indianStatesAndDistricts[newTerritory.state]) {
      setDistricts(indianStatesAndDistricts[newTerritory.state]);
    } else {
      setDistricts([]);
    }
  }, [newTerritory.state]);

  // Real-time Rich Monopoly Collision Check
  useEffect(() => {
    setOverrideApproved(false);
    if (
      newTerritory.monopolyStatus !== 'Monopoly' ||
      !newTerritory.state ||
      !newTerritory.district
    ) {
      setSelfWarning('');
      setRichConflict(null);
      return;
    }

    const existingInSelf = territories.find(
      (t) =>
        t.state.toLowerCase() === newTerritory.state.toLowerCase() &&
        t.district.toLowerCase() === newTerritory.district.toLowerCase() &&
        t.monopolyStatus === 'Monopoly',
    );
    if (existingInSelf) {
      setSelfWarning(
        `${customer.firmName} already holds Monopoly rights in ${newTerritory.district}, ${newTerritory.state}.`,
      );
      setRichConflict(null);
      return;
    }
    setSelfWarning('');

    const runLocalFallback = () => {
      const conflict = findMonopolyDistrictConflict({
        customers: allCustomers,
        targetState: newTerritory.state,
        targetDistrict: newTerritory.district,
        targetType: 'Monopoly',
        excludeCustomerId: customer.id,
      });
      if (!conflict) {
        setRichConflict(null);
        return;
      }
      const holder = conflict.conflictCustomer;
      const d180 = new Date(Date.now() - 180 * 86400000);
      const holderInvs = invoices.filter(
        (i) => i.customerId === holder.id && i.reconciliationSource !== 'SUPERSEDED_BY_MARG',
      );
      const total6m = holderInvs
        .filter((i) => new Date(i.date) >= d180)
        .reduce((s, i) => s + (Number(i.totalAmount) || 0), 0);
      const lastDate =
        holderInvs.map((i) => i.date.slice(0, 10)).sort().reverse()[0] ||
        holder.lastOrderDate ||
        null;

      setRichConflict({
        existingClientId: holder.id,
        existingClientName: holder.firmName || holder.name,
        assignedExecutive: extractOwnerTag(holder.tags) || 'Unassigned',
        avg6mMonthlySale: total6m > 0 ? Math.round(total6m / 6) : Math.round(holder.avg6MoSales || 0),
        total6mSales: Math.round(total6m),
        lastOrderDate: lastDate,
        state: conflict.state,
        district: conflict.district,
      });
    };

    if (isDemoMode || customer.id.startsWith('demo-')) {
      runLocalFallback();
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.rpc('check_district_monopoly_conflict', {
          p_state: newTerritory.state,
          p_district: newTerritory.district,
          p_exclude_customer_id: customer.id,
          p_is_demo: false,
        });
        if (cancelled) return;
        const row = Array.isArray(data) ? data[0] : data;
        if (!error && row) {
          if (row.has_conflict) {
            setRichConflict({
              existingClientId: row.existing_client_id,
              existingClientName: row.existing_client_name || 'Existing Partner',
              assignedExecutive: row.assigned_executive || 'Unassigned',
              avg6mMonthlySale: Number(row.avg_6m_monthly_sale) || 0,
              total6mSales: Number(row.total_6m_sales) || 0,
              lastOrderDate: row.last_order_date || null,
              state: newTerritory.state,
              district: newTerritory.district,
            });
          } else {
            setRichConflict(null);
          }
          return;
        }
      } catch {
        // graceful fallback below
      }
      if (!cancelled) runLocalFallback();
    })();

    return () => {
      cancelled = true;
    };
  }, [
    newTerritory.monopolyStatus,
    newTerritory.state,
    newTerritory.district,
    territories,
    allCustomers,
    invoices,
    customer.id,
    customer.firmName,
    isDemoMode,
  ]);

  const loadTerritories = async () => {
    if (isDemoMode || customer.id.startsWith('demo-')) {
      setTerritories([
        {
          id: `demo-terr-${customer.id}`,
          customerId: customer.id,
          state: customer.state,
          district: customer.district,
          monopolyStatus: customer.monopolyStatus,
        },
      ]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const data = await fetchTerritoriesForCustomer(customer.id);
      setTerritories(data);
    } catch {
      addToast('Failed to load territories', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddTerritory = async () => {
    if (!newTerritory.state || !newTerritory.district) {
      addToast('Please select state and district', 'error');
      return;
    }
    if (selfWarning) {
      addToast(selfWarning, 'error');
      return;
    }
    if (richConflict && !overrideApproved) {
      addToast('Monopoly conflict detected. Switch to Non-Monopoly or override as Super Admin.', 'error');
      return;
    }

    if (isDemoMode || customer.id.startsWith('demo-')) {
      setTerritories((prev) => [
        ...prev,
        {
          id: `demo-terr-${Date.now()}`,
          customerId: customer.id,
          ...newTerritory,
        },
      ]);
      addToast(`${newTerritory.district} added (${newTerritory.monopolyStatus})!`, 'success');
      setNewTerritory({ state: newTerritory.state, district: '', monopolyStatus: 'Non-Monopoly' });
      setOverrideApproved(false);
      return;
    }

    setIsAdding(true);
    try {
      await addTerritory(customer.id, newTerritory);
      addToast('District allocated successfully!', 'success');
      setNewTerritory({ state: newTerritory.state, district: '', monopolyStatus: 'Non-Monopoly' });
      setOverrideApproved(false);
      await loadTerritories();
    } catch (error: any) {
      addToast(error?.message || 'Failed to add territory', 'error');
    } finally {
      setIsAdding(false);
    }
  };

  const handleDeleteTerritory = async (territoryId: string) => {
    if (!window.confirm('Remove this district allocation?')) return;
    if (isDemoMode || customer.id.startsWith('demo-')) {
      setTerritories((prev) => prev.filter((t) => t.id !== territoryId));
      addToast('District removed (Demo Mode)', 'success');
      return;
    }
    try {
      await deleteTerritory(territoryId);
      addToast('District removed successfully!', 'success');
      await loadTerritories();
    } catch {
      addToast('Failed to remove territory', 'error');
    }
  };

  if (!isOpen) return null;

  const isBlocked = Boolean(selfWarning) || (Boolean(richConflict) && !overrideApproved);

  return (
    <div
      className="fixed inset-0 z-[230] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600/15 text-blue-600 dark:text-blue-400">
              <MapPin className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-foreground">Multi-District Territory Allocator</h2>
              <p className="text-xs text-muted-foreground">{customer.firmName || customer.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Allocated District Chips */}
          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Allocated Districts ({territories.length})
            </p>
            {isLoading ? (
              <div className="flex justify-center py-6"><Spinner /></div>
            ) : territories.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                No districts allocated yet. Add a district below.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {territories.map((t, idx) => (
                  <div
                    key={t.id || `${t.state}-${t.district}-${idx}`}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                      t.monopolyStatus === 'Monopoly'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                        : 'border-border bg-muted/40 text-foreground'
                    }`}
                  >
                    {t.monopolyStatus === 'Monopoly' ? (
                      <Lock className="h-3 w-3" />
                    ) : (
                      <Unlock className="h-3 w-3 text-muted-foreground" />
                    )}
                    <span>
                      {t.district}, {t.state}
                    </span>
                    <span className="rounded bg-background/80 px-1.5 py-0.5 text-[9px] font-bold uppercase">
                      {t.monopolyStatus}
                    </span>
                    {t.id && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteTerritory(t.id!)}
                        className="ml-0.5 text-muted-foreground hover:text-rose-500 cursor-pointer"
                        title="Remove district"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add District Builder */}
          <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">+ Add District Allocation</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-muted-foreground">State</label>
                <select
                  value={newTerritory.state}
                  onChange={(e) =>
                    setNewTerritory((prev) => ({ ...prev, state: e.target.value, district: '' }))
                  }
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs text-foreground"
                >
                  <option value="">Select State</option>
                  {indianStates.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-muted-foreground">District</label>
                <select
                  value={newTerritory.district}
                  onChange={(e) => setNewTerritory((prev) => ({ ...prev, district: e.target.value }))}
                  disabled={!newTerritory.state}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs text-foreground disabled:opacity-50"
                >
                  <option value="">Select District</option>
                  {districts.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-muted-foreground">Lock Type</label>
                <select
                  value={newTerritory.monopolyStatus}
                  onChange={(e) =>
                    setNewTerritory((prev) => ({
                      ...prev,
                      monopolyStatus: e.target.value as MonopolyStatus,
                    }))
                  }
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs text-foreground"
                >
                  <option value="Non-Monopoly">Non-Monopoly</option>
                  <option value="Monopoly">Monopoly (Exclusive)</option>
                </select>
              </div>
            </div>

            {selfWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{selfWarning}</span>
              </div>
            )}

            {/* Rich Monopoly Conflict Warning Banner */}
            {richConflict && (
              <div className="rounded-xl border border-rose-500/45 bg-rose-500/10 p-4 text-xs space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-bold text-rose-700 dark:text-rose-300 text-sm">
                      {richConflict.district}, {richConflict.state} is already allocated as MONOPOLY
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-foreground">
                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-foreground">Existing Holder:</span>
                        <button
                          type="button"
                          onClick={() => {
                            const found = allCustomers.find((c) => c.id === richConflict.existingClientId);
                            if (found) {
                              onClose();
                              openDetailModal(found, 'profile');
                            }
                          }}
                          className="inline-flex items-center gap-1 font-bold text-primary hover:underline cursor-pointer"
                        >
                          {richConflict.existingClientName}
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Assigned Exec:</span>{' '}
                        <strong className="text-foreground">{richConflict.assignedExecutive}</strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Avg Last 6M Sale:</span>{' '}
                        <strong className="font-mono text-rose-700 dark:text-rose-300">
                          {formatINR(richConflict.avg6mMonthlySale)} / mo
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Last Order:</span>{' '}
                        <strong className="font-mono text-foreground">
                          {richConflict.lastOrderDate || 'No recent orders'}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-rose-500/20">
                  <button
                    type="button"
                    onClick={() =>
                      setNewTerritory((prev) => ({ ...prev, monopolyStatus: 'Non-Monopoly' }))
                    }
                    className="rounded-lg border border-border bg-background px-3 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    Switch to Non-Monopoly
                  </button>
                  {isSuperAdmin && !overrideApproved && (
                    <button
                      type="button"
                      onClick={() => setOverrideApproved(true)}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      Override / Reassign Monopoly (Super Admin)
                    </button>
                  )}
                  {overrideApproved && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Override approved
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={isAdding || isBlocked || !newTerritory.state || !newTerritory.district}
                onClick={() => void handleAddTerritory()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {isAdding ? 'Allocating…' : '+ Add District'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ManageTerritoriesModal;
