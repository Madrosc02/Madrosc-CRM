import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, ExternalLink, FileText, ShieldCheck } from 'lucide-react';
import { createDefaultCollaterals, createDefaultShareEvents } from '../../data/mockLeads';
import { useLeads } from '../../contexts/LeadsContext';
import { getCollateralByTokenInDb, recordCollateralViewInDb } from '../../services/leadsApi';
import type { PublicCollateralViewPayload } from '../../types';
import Spinner from '../../components/ui/Spinner';

export const CollateralShareViewerPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const { collaterals, collateralShareEvents, leads, isDemoMode, recordDemoCollateralView } = useLeads();

  const [payload, setPayload] = useState<PublicCollateralViewPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const tok = (token || '').trim();
    if (!tok) {
      setLoading(false);
      return;
    }

    const resolve = async () => {
      setLoading(true);
      try {
        // 1. Check live Supabase RPC first
        const remote = await getCollateralByTokenInDb(tok).catch(() => null);
        if (remote) {
          const tracked = await recordCollateralViewInDb(tok).catch(() => null);
          if (!cancelled) {
            setPayload({
              ...remote,
              openedAt: tracked?.openedAt || remote.openedAt || new Date().toISOString(),
              openCount: tracked?.openCount || remote.openCount + 1,
            });
          }
          return;
        }

        // 2. Fallback to Demo / session events (only in Demo Mode or active in-session shares)
        const events =
          collateralShareEvents.length > 0
            ? collateralShareEvents
            : isDemoMode
              ? createDefaultShareEvents()
              : [];
        const cols =
          collaterals.length > 0
            ? collaterals
            : isDemoMode
              ? createDefaultCollaterals(true)
              : [];
        const ev = events.find((e) => e.shareToken === tok);
        if (ev) {
          const col = cols.find((c) => c.id === ev.collateralId);
          const lead = leads.find((l) => l.id === ev.leadId);
          const updated = recordDemoCollateralView(tok) || ev;
          if (!cancelled && col) {
            setPayload({
              eventId: updated.id,
              shareToken: updated.shareToken,
              sharedBy: updated.sharedBy,
              sharedVia: updated.sharedVia,
              openedAt: updated.openedAt || new Date().toISOString(),
              openCount: updated.openCount,
              sharedAt: updated.createdAt,
              collateralId: col.id,
              title: col.title,
              collateralType: col.collateralType,
              segment: col.segment,
              fileUrl: col.fileUrl,
              summaryNote: col.summaryNote,
              whatsappCaption: col.whatsappCaption,
              prospectFirm: lead?.firmName || 'Valued Franchise Partner',
              district: lead?.district || 'India',
              state: lead?.state || '',
            });
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void resolve();
    return () => {
      cancelled = true;
    };
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-dvh bg-background text-foreground flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-border bg-card shadow-xl overflow-hidden">
        <div className="bg-slate-950 text-white px-6 py-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-600 text-lg font-bold">
              M
            </span>
            <div>
              <h1 className="text-base font-bold">Madrosc Pharma — Official Partner Vault</h1>
              <p className="text-xs text-slate-300">WHO-GMP &amp; ISO 9001:2015 Certified PCD Formulations</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
            <ShieldCheck className="size-3.5" />
            Verified Asset
          </span>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-3 text-sm text-muted-foreground">
              <Spinner className="size-7" />
              Loading Madrosc Pharma collateral...
            </div>
          ) : !payload ? (
            <div className="py-10 text-center space-y-2">
              <FileText className="mx-auto size-9 text-muted-foreground" />
              <h2 className="text-lg font-bold text-foreground">Collateral Link Unavailable</h2>
              <p className="text-sm text-muted-foreground">
                This tracked link is expired or invalid. Contact your Madrosc Acquisition Executive for a fresh copy.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
                <span className="font-semibold">
                  Prepared exclusively for <strong>{payload.prospectFirm}</strong>
                  {payload.district ? ` (${payload.district}, ${payload.state})` : ''}
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                  <CheckCircle2 className="size-3.5" />
                  View #{payload.openCount} Logged
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-info-soft px-2.5 py-0.5 text-[11px] font-bold text-primary">
                    {payload.collateralType}
                  </span>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                    Segment: {payload.segment}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-foreground">{payload.title}</h2>
                <p className="text-sm text-muted-foreground leading-relaxed">{payload.summaryNote}</p>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground">
                  Shared by <strong className="text-foreground">{payload.sharedBy}</strong> via{' '}
                  {payload.sharedVia}
                </div>
                <a
                  href={payload.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover"
                >
                  <ExternalLink className="size-4" />
                  Open / Download Collateral PDF
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CollateralShareViewerPage;
