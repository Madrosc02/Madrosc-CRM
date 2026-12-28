import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, FileSpreadsheet, PhoneCall } from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { resolveProformaWorkspace } from '../../lib/partnerProforma';
import type { LeadProforma } from '../../types';

interface UnpaidProformasAlertPanelProps {
  proformas: LeadProforma[];
}

/**
 * PHASE 6A: Quote-to-Cash 48-Hour Unpaid Proforma Follow-Up Tracker.
 */
export const UnpaidProformasAlertPanel: React.FC<UnpaidProformasAlertPanelProps> = ({
  proformas,
}) => {
  const navigate = useNavigate();

  const overdueProformas = useMemo(() => {
    const cutoffMs = Date.now() - 48 * 3_600_000;
    return proformas
      .filter((p) => {
        if (p.deletedAt || resolveProformaWorkspace(p) !== 'acquisition') return false;
        const status = (p as any).fulfillmentStatus || p.status;
        if (status !== 'Sent to Party' && status !== 'Payment Awaited' && status !== 'Sent') {
          return false;
        }
        const refIso = (p as any).sentToPartyAt || p.createdAt;
        const ts = new Date(refIso).getTime();
        return !Number.isNaN(ts) && ts <= cutoffMs;
      })
      .map((p) => {
        const refIso = (p as any).sentToPartyAt || p.createdAt;
        const daysWaiting = Math.max(
          2,
          Math.floor((Date.now() - new Date(refIso).getTime()) / 86_400_000),
        );
        return { proforma: p, daysWaiting };
      })
      .sort((a, b) => b.daysWaiting - a.daysWaiting)
      .slice(0, 10);
  }, [proformas]);

  if (overdueProformas.length === 0) return null;

  return (
    <div className="card-base overflow-hidden border-amber-500/35">
      <div className="px-4 py-3 border-b border-border bg-amber-50/70 dark:bg-amber-950/25 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="size-4 text-amber-600 dark:text-amber-400" />
          <div>
            <h2 className="text-sm font-bold text-foreground">
              Unpaid Proformas (&gt;48h Follow-Up) · {overdueProformas.length}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Sent / Payment Awaited quotations awaiting confirmation or Marg billing
            </p>
          </div>
        </div>
      </div>

      <div className="divide-y divide-border">
        {overdueProformas.map(({ proforma, daysWaiting }) => (
          <div
            key={proforma.id}
            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-muted/25"
          >
            <div className="min-w-0">
              <p className="font-bold text-foreground truncate">{proforma.billToFirm}</p>
              <p className="text-[11px] text-muted-foreground font-mono">
                {proforma.proformaNumber} · {formatINR(proforma.grandTotal)} ·{' '}
                <span className="font-bold text-amber-700 dark:text-amber-300">
                  {daysWaiting}d waiting
                </span>
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {proforma.leadId && (
                <button
                  type="button"
                  onClick={() => navigate(`/leads/call-mode?leadId=${proforma.leadId}`)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <PhoneCall className="size-3" />
                  Dial Now
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  navigate(
                    resolveProformaWorkspace(proforma) === 'partner_crm' && proforma.customerId
                      ? `/proforma?customerId=${proforma.customerId}&proformaId=${proforma.id}`
                      : `/leads/proforma?leadId=${proforma.leadId || ''}&proformaId=${proforma.id}`,
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                <FileSpreadsheet className="size-3" />
                Update Status
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
