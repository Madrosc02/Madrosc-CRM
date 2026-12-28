import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  MessageSquareReply,
  Percent,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { filterProformasByWorkspace } from '../../lib/partnerProforma';
import type { AcquisitionRateApproval, RateApprovalStatus } from '../../types';
import Spinner from '../ui/Spinner';

interface RateApprovalsQueuePanelProps {
  compact?: boolean;
}

const STATUS_BADGE: Record<RateApprovalStatus, string> = {
  Pending: 'border-amber-500/35 bg-amber-50/75 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300',
  Approved: 'border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300',
  'Counter-Offered': 'border-sky-500/35 bg-sky-50/75 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300',
  Rejected: 'border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300',
};

export const RateApprovalsQueuePanel: React.FC<RateApprovalsQueuePanelProps> = ({
  compact = false,
}) => {
  const navigate = useNavigate();
  const { enterpriseRole, userRole } = useAuth();
  const { leads, leadProformas, rateApprovals, decideRateApproval } = useLeads();
  const { addToast } = useToast();

  const [statusFilter, setStatusFilter] = useState<'ALL' | RateApprovalStatus>('Pending');
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const canDecide =
    enterpriseRole === 'super_admin' ||
    enterpriseRole === 'sales_manager' ||
    userRole === 'admin';

  const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const proformaMap = useMemo(
    () => new Map(filterProformasByWorkspace(leadProformas, 'acquisition').map((p) => [p.id, p])),
    [leadProformas],
  );

  const pendingCount = useMemo(
    () => rateApprovals.filter((a) => a.status === 'Pending').length,
    [rateApprovals],
  );

  const filtered = useMemo(
    () =>
      rateApprovals.filter((r) => statusFilter === 'ALL' || r.status === statusFilter),
    [rateApprovals, statusFilter],
  );

  const handleDecision = async (req: AcquisitionRateApproval, status: RateApprovalStatus) => {
    const note = (decisionNotes[req.id] || '').trim();
    if ((status === 'Counter-Offered' || status === 'Rejected') && !note) {
      addToast(`Please enter a ${status.toLowerCase()} note or revised terms first.`, 'error');
      return;
    }
    setBusyId(req.id);
    try {
      await decideRateApproval({
        id: req.id,
        status,
        decisionNote: note || (status === 'Approved' ? 'Approved as requested.' : ''),
        validUntil:
          status === 'Approved' ? new Date(Date.now() + 72 * 3_600_000).toISOString() : null,
      });
      addToast(`${req.requestCode} marked ${status}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update approval request', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
      <div className="border-b border-border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Percent className="size-4 text-primary" />
          <h3 className="text-sm font-bold text-foreground">
            Scheme &amp; Special Rate Approvals
          </h3>
          {pendingCount > 0 && (
            <span className="rounded-full border border-amber-500/35 bg-amber-50/75 dark:bg-amber-950/35 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
              {pendingCount} Pending
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {(['Pending', 'Approved', 'Counter-Offered', 'Rejected', 'ALL'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-full border px-2.5 py-0.5 font-semibold cursor-pointer ${
                statusFilter === st
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              {st === 'ALL' ? `All (${rateApprovals.length})` : st}
            </button>
          ))}
        </div>
      </div>

      <div className={`divide-y divide-border ${compact ? 'max-h-[400px] overflow-y-auto custom-scrollbar' : ''}`}>
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No scheme or special rate requests in {statusFilter === 'ALL' ? 'this queue' : statusFilter}.
          </div>
        ) : (
          filtered.map((req) => {
            const lead = leadMap.get(req.leadId);
            const proforma = req.proformaId ? proformaMap.get(req.proformaId) : undefined;
            const isBusy = busyId === req.id;

            return (
              <div key={req.id} className="p-4 space-y-2.5 text-xs hover:bg-muted/20">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-muted px-2 py-0.5 font-mono text-[10px] font-bold text-foreground">
                        {req.requestCode}
                      </span>
                      <span className="rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-semibold text-foreground">
                        {req.requestType}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE[req.status]}`}
                      >
                        {req.status}
                      </span>
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        Routed to: <strong className="text-foreground">{req.routedTo}</strong>
                      </span>
                      {proforma && (
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/leads/proforma?leadId=${req.leadId}&proformaId=${proforma.id}`)
                          }
                          className="inline-flex items-center gap-1 rounded border border-primary/35 bg-info-soft px-2 py-0.5 text-[10px] font-bold text-primary hover:opacity-90 cursor-pointer"
                        >
                          <FileSpreadsheet className="size-3" />
                          {proforma.proformaNumber}
                        </button>
                      )}
                    </div>

                    <p className="text-sm font-bold text-foreground">
                      {lead?.firmName || 'Prospect Lead'}{' '}
                      <span className="text-xs font-normal text-muted-foreground">
                        · {req.productSummary} · Est. Order{' '}
                        <strong className="font-mono text-foreground">
                          {formatINR(req.expectedOrderValue)}
                        </strong>
                      </span>
                    </p>
                  </div>

                  <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                    Requested by <strong>{req.requestedBy}</strong> ·{' '}
                    {new Date(req.createdAt).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg border border-border bg-muted/30 p-2.5">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Standard Terms
                    </p>
                    <p className="font-semibold text-foreground">{req.standardOffer}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                      Requested Exception
                    </p>
                    <p className="font-bold text-foreground">{req.requestedOffer}</p>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground">
                  <strong className="text-foreground">Justification:</strong> {req.justification}
                </p>

                {req.decisionNote && (
                  <p className="rounded-lg border border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/25 px-3 py-1.5 text-xs text-foreground">
                    <strong>Decision ({req.decidedBy || req.routedTo}):</strong> {req.decisionNote}
                  </p>
                )}

                {req.status === 'Pending' && canDecide && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={decisionNotes[req.id] || ''}
                      onChange={(e) =>
                        setDecisionNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      placeholder="Decision note or counter-offer terms (required for Counter-Offer / Reject)..."
                      className="flex-1 min-w-[220px] rounded-lg border border-input bg-background px-3 py-1.5 text-xs text-foreground"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDecision(req, 'Approved')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                    >
                      {isBusy ? <Spinner className="size-3.5" /> : <CheckCircle2 className="size-3.5" />}
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDecision(req, 'Counter-Offered')}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
                    >
                      <MessageSquareReply className="size-3.5" />
                      Counter-Offer
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDecision(req, 'Rejected')}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-50/75 dark:bg-rose-950/35 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      <XCircle className="size-3.5" />
                      Reject
                    </button>
                  </div>
                )}

                {req.status === 'Pending' && !canDecide && (
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    <Clock className="size-3" /> Awaiting {req.routedTo} decision
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
