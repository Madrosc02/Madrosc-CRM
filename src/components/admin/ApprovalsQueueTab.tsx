import React, { useMemo, useState } from 'react';
import {
  BadgeIndianRupee,
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  Percent,
  Plus,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ApprovalRequestItem,
  ApprovalRequestType,
  ApprovalStatus,
} from '../../lib/adminGovernance';
import type { Customer } from '../../types';
import Spinner from '../ui/Spinner';

interface ApprovalsQueueTabProps {
  approvals: ApprovalRequestItem[];
  customers: Customer[];
  onResolveApproval: (
    item: ApprovalRequestItem,
    decision: 'approved' | 'rejected',
    remark: string,
  ) => Promise<void>;
  onCreateApproval: (payload: {
    requestType: ApprovalRequestType;
    customerId?: string | null;
    partnerName: string;
    stateDistrict: string;
    requestedBy: string;
    currentValue: string;
    requestedValue: string;
    justification: string;
  }) => Promise<void>;
}

const TYPE_META: Record<
  ApprovalRequestType,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
  }
> = {
  credit_limit: {
    label: 'Credit Limit Increase',
    icon: BadgeIndianRupee,
    badgeClass:
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  sub_floor_discount: {
    label: 'Sub-Floor Scheme Discount',
    icon: Percent,
    badgeClass:
      'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  monopoly_lock: {
    label: 'Monopoly District Lock',
    icon: Lock,
    badgeClass:
      'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  },
};

export const ApprovalsQueueTab: React.FC<ApprovalsQueueTabProps> = ({
  approvals,
  customers,
  onResolveApproval,
  onCreateApproval,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | ApprovalStatus>('pending');
  const [typeFilter, setTypeFilter] = useState<'all' | ApprovalRequestType>('all');
  const [remarksById, setRemarksById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // New Escalation Modal state
  const [isNewOpen, setIsNewOpen] = useState(false);
  const [newType, setNewType] = useState<ApprovalRequestType>('credit_limit');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(customers[0]?.id || '');
  const [requestedBy, setRequestedBy] = useState('Sneha M.');
  const [currentVal, setCurrentVal] = useState('₹1,50,000 limit');
  const [requestedVal, setRequestedVal] = useState('₹2,50,000 limit');
  const [justification, setJustification] = useState('');
  const [isSubmittingNew, setIsSubmittingNew] = useState(false);

  const counts = useMemo(() => {
    return {
      all: approvals.length,
      pending: approvals.filter((a) => a.status === 'pending').length,
      approved: approvals.filter((a) => a.status === 'approved').length,
      rejected: approvals.filter((a) => a.status === 'rejected').length,
    };
  }, [approvals]);

  const filtered = useMemo(() => {
    return approvals.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (typeFilter !== 'all' && item.requestType !== typeFilter) return false;
      return true;
    });
  }, [approvals, statusFilter, typeFilter]);

  const handleAction = async (item: ApprovalRequestItem, decision: 'approved' | 'rejected') => {
    setBusyId(item.id);
    try {
      await onResolveApproval(item, decision, remarksById[item.id] || '');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = customers.find((c) => c.id === selectedCustomerId);
    setIsSubmittingNew(true);
    try {
      await onCreateApproval({
        requestType: newType,
        customerId: cust?.id || null,
        partnerName: cust?.firmName || cust?.name || 'Franchise Partner',
        stateDistrict: cust ? `${cust.district}, ${cust.state}` : 'Chandigarh',
        requestedBy: requestedBy.trim() || 'Inside Sales Exec',
        currentValue: currentVal.trim(),
        requestedValue: requestedVal.trim(),
        justification: justification.trim(),
      });
      setJustification('');
      setIsNewOpen(false);
    } finally {
      setIsSubmittingNew(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {(['pending', 'approved', 'rejected', 'all'] as const).map((tab) => {
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  active
                    ? 'border-indigo-500/40 bg-indigo-600 text-white shadow-xs'
                    : 'border-border bg-background text-foreground hover:bg-muted'
                }`}
              >
                <span>{tab}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {counts[tab]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | ApprovalRequestType)}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Escalation Types</option>
            <option value="credit_limit">Credit Limit Increase</option>
            <option value="sub_floor_discount">Sub-Floor Scheme Discount</option>
            <option value="monopoly_lock">Monopoly District Lock</option>
          </select>

          <button
            type="button"
            onClick={() => setIsNewOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Escalation Request
          </button>
        </div>
      </div>

      {/* Escalation Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
          <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
          <h4 className="text-sm font-semibold text-foreground">No requests in this queue</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Inside-sales escalations for credit limits, sub-floor discounts, and monopoly locks appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const meta = TYPE_META[item.requestType];
            const Icon = meta.icon;
            const isPending = item.status === 'pending';
            const isBusy = busyId === item.id;
            const createdDate = new Date(item.createdAt);

            return (
              <div
                key={item.id}
                className="rounded-xl border border-border bg-card p-5 shadow-sm transition-colors"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-2.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {meta.label}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                          item.status === 'approved'
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : item.status === 'rejected'
                            ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        <Clock className="h-3 w-3" />
                        {item.status}
                      </span>

                      <span className="text-xs text-muted-foreground">
                        {!Number.isNaN(createdDate.getTime())
                          ? createdDate.toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : ''}
                      </span>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-bold text-foreground">{item.partnerName}</h4>
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          {item.stateDistrict}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Raised by <strong className="text-foreground">{item.requestedBy}</strong> (
                        {item.requesterRole})
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/40 p-3 sm:grid-cols-2">
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Current Policy / Baseline
                        </span>
                        <div className="mt-0.5 text-sm font-medium text-foreground">
                          {item.currentValue}
                        </div>
                      </div>
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Requested Exception
                        </span>
                        <div className="mt-0.5 text-sm font-bold text-indigo-600 dark:text-indigo-400">
                          {item.requestedValue}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-foreground/90">
                      <span className="font-semibold text-muted-foreground">Justification: </span>
                      {item.justification}
                    </p>
                  </div>

                  {/* Maker-Checker Action Column */}
                  <div className="w-full shrink-0 space-y-2.5 border-t border-border pt-3 lg:w-80 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                    {isPending ? (
                      <>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Manager Remark Note
                          </label>
                          <textarea
                            rows={2}
                            value={remarksById[item.id] || ''}
                            onChange={(e) =>
                              setRemarksById((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            placeholder="Add approval condition or rejection reason..."
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(item, 'approved')}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                          >
                            {isBusy ? (
                              <Spinner className="h-3.5 w-3.5" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(item, 'rejected')}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 disabled:opacity-50 dark:text-rose-300 cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs space-y-1">
                        <div className="font-semibold text-foreground">
                          Reviewed by {item.reviewedBy || 'Administrator'}
                        </div>
                        <div className="text-muted-foreground">
                          Remark: {item.managerRemark || 'No remark logged'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Escalation Modal */}
      {isNewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-border bg-card shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-muted/40 px-5 py-4">
              <h3 className="text-base font-bold text-foreground">
                Log Maker-Checker Escalation Request
              </h3>
              <button
                type="button"
                onClick={() => setIsNewOpen(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-accent cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubmit} className="p-5 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Escalation Type
                  </label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as ApprovalRequestType)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  >
                    <option value="credit_limit">Credit Limit Increase</option>
                    <option value="sub_floor_discount">Sub-Floor Scheme Discount</option>
                    <option value="monopoly_lock">Monopoly District Lock</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Franchise Partner
                  </label>
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.firmName || c.name} ({c.district})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Requested By
                  </label>
                  <input
                    type="text"
                    required
                    value={requestedBy}
                    onChange={(e) => setRequestedBy(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Current Policy
                  </label>
                  <input
                    type="text"
                    required
                    value={currentVal}
                    onChange={(e) => setCurrentVal(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Requested Exception
                  </label>
                  <input
                    type="text"
                    required
                    value={requestedVal}
                    onChange={(e) => setRequestedVal(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Commercial Justification
                </label>
                <textarea
                  rows={3}
                  required
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  placeholder="Provide business rationale, order value, and collection track record..."
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsNewOpen(false)}
                  className="rounded-lg border border-border px-4 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingNew}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  {isSubmittingNew ? <Spinner className="h-3.5 w-3.5" /> : null}
                  Submit to Queue
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
