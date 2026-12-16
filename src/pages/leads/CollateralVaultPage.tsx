import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  FolderKanban,
  Lock,
  MessageSquare,
  PhoneCall,
  Search,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { COLLATERAL_TYPES } from '../../lib/leadsEngine';
import { buildWhatsAppUrl } from '../../utils';
import type { CollateralType } from '../../types';

export const CollateralVaultPage: React.FC = () => {
  const navigate = useNavigate();
  const { enterpriseRole, selectWorkspace } = useAuth();
  const {
    leads,
    collaterals,
    collateralShareEvents,
    shareCollateralWithLead,
    logLeadWhatsApp,
  } = useLeads();
  const { addToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'All' | CollateralType>('All');
  const [selectedLeadId, setSelectedLeadId] = useState<string>(() => {
    const firstActive = leads.find((l) => l.stage !== 'Converted' && l.stage !== 'Lost');
    return firstActive?.id || '';
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeLeads = useMemo(
    () => leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost'),
    [leads],
  );
  const selectedLead = useMemo(
    () => leads.find((l) => l.id === selectedLeadId) || activeLeads[0] || null,
    [leads, selectedLeadId, activeLeads],
  );
  const leadsById = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const collateralsById = useMemo(() => new Map(collaterals.map((c) => [c.id, c])), [collaterals]);

  const activeCollaterals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return collaterals.filter((c) => {
      if (!c.isActive) return false;
      if (typeFilter !== 'All' && c.collateralType !== typeFilter) return false;
      if (q) {
        const hay = `${c.title} ${c.collateralType} ${c.segment} ${c.summaryNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [collaterals, typeFilter, searchQuery]);

  const viewedAlerts = useMemo(
    () =>
      collateralShareEvents
        .filter((ev) => Boolean(ev.openedAt) || ev.openCount > 0)
        .sort(
          (a, b) =>
            new Date(b.openedAt || b.createdAt).getTime() -
            new Date(a.openedAt || a.createdAt).getTime(),
        ),
    [collateralShareEvents],
  );

  const isLeadDndBlocked = Boolean(selectedLead && (selectedLead.doNotDisturb || !selectedLead.whatsappOptIn));

  const handleTrackedWhatsAppShare = async (colId: string) => {
    if (!selectedLead) {
      addToast('Select a target prospect first.', 'error');
      return;
    }
    if (selectedLead.doNotDisturb || !selectedLead.whatsappOptIn) {
      addToast(
        `WhatsApp blocked: ${selectedLead.firmName} opted out / Do Not Disturb (DPDP policy).`,
        'error',
      );
      return;
    }
    const col = collateralsById.get(colId);
    if (!col) return;

    const { shareUrl } = await shareCollateralWithLead({
      collateralId: col.id,
      leadId: selectedLead.id,
      sharedVia: 'WhatsApp',
    });

    const body = `${col.whatsappCaption}\n${shareUrl}\n\nNamaste ${selectedLead.contactPerson}, let me know once you review — ${selectedLead.assignedTo}, Madrosc Pharma`;
    const waUrl = buildWhatsAppUrl(selectedLead.whatsappNumber || selectedLead.phoneNormalized, body);
    await logLeadWhatsApp({
      leadId: selectedLead.id,
      templateName: `Collateral: ${col.title}`,
      renderedBody: body,
      activityType: 'WhatsApp Pitch',
      outcome: `Tracked Collateral Sent`,
    });
    if (waUrl) window.open(waUrl, '_blank', 'noopener,noreferrer');
    addToast(`Tracked link shared with ${selectedLead.firmName} on WhatsApp.`, 'success');
  };

  const handleCopyTrackedLink = async (colId: string) => {
    if (!selectedLead) {
      addToast('Select a target prospect first.', 'error');
      return;
    }
    const { shareUrl } = await shareCollateralWithLead({
      collateralId: colId,
      leadId: selectedLead.id,
      sharedVia: 'Link Copy',
    });
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(colId);
      setTimeout(() => setCopiedId(null), 1600);
      addToast(`Tracked link copied for ${selectedLead.firmName}.`, 'success');
    } catch {
      addToast('Copy failed.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Brand &amp; Collateral Vault
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Tracked Visual Aids, WHO-GMP/ISO Certificates, Sample Box Showcases &amp; Rate Cards with live prospect view alerts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {enterpriseRole === 'super_admin' && (
            <button
              type="button"
              onClick={() => {
                selectWorkspace('partner_crm');
                navigate('/admin?tab=collaterals');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <Settings2 className="size-3.5 text-primary" />
              Manage Vault Assets
            </button>
          )}
        </div>
      </div>

      {/* Live Prospect View Alerts Banner */}
      {viewedAlerts.length > 0 && (
        <section className="rounded-xl border border-sky-300/70 bg-sky-50/70 p-4 dark:border-sky-800/60 dark:bg-sky-950/30 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
              <Eye className="size-4 text-sky-600 dark:text-sky-400" />
              Live Collateral Viewed Alerts — Call Now ({viewedAlerts.length})
            </h2>
            <span className="text-[11px] font-medium text-sky-800 dark:text-sky-300">
              High-intent prospects actively reading your decks
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {viewedAlerts.slice(0, 6).map((ev) => {
              const lead = leadsById.get(ev.leadId);
              const col = collateralsById.get(ev.collateralId);
              return (
                <div
                  key={ev.id}
                  className="rounded-lg border border-border bg-card px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      {lead?.firmName || 'Prospect'}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {col?.title || 'Collateral'} · <strong>{ev.openCount} views</strong>
                    </p>
                  </div>
                  {lead && (
                    <button
                      type="button"
                      onClick={() => navigate(`/leads/call-mode?leadId=${lead.id}`)}
                      className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover shrink-0 cursor-pointer"
                    >
                      <PhoneCall className="size-3" />
                      Call Now
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Target Prospect & Filter Bar */}
      <div className="card-base p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search visual aid, certificate, segment..."
              className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm text-foreground"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'All' | CollateralType)}
            className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
          >
            <option value="All">All Collateral Types</option>
            {COLLATERAL_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={selectedLead?.id || ''}
            onChange={(e) => setSelectedLeadId(e.target.value)}
            className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
          >
            <option value="">Select Target Prospect for Tracked Share...</option>
            {activeLeads.map((l) => (
              <option key={l.id} value={l.id}>
                Target: {l.firmName} ({l.district}, {l.state})
              </option>
            ))}
          </select>
        </div>

        {selectedLead && isLeadDndBlocked && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 flex items-center gap-2">
            <Lock className="size-3.5 shrink-0" />
            <span>
              <strong>DPDP Guardrail:</strong> {selectedLead.firmName} opted out / Do Not Disturb — WhatsApp sharing is disabled.
            </span>
          </div>
        )}
      </div>

      {/* Collateral Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {activeCollaterals.map((col) => {
          const shareCount = collateralShareEvents.filter((e) => e.collateralId === col.id).length;
          const openTotal = collateralShareEvents
            .filter((e) => e.collateralId === col.id)
            .reduce((s, e) => s + (e.openCount || 0), 0);

          return (
            <article
              key={col.id}
              className="card-base p-5 flex flex-col justify-between gap-4 hover:shadow-md transition-shadow"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-300/70 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
                    <FileText className="size-3" />
                    {col.collateralType}
                  </span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">
                    {col.segment}
                  </span>
                </div>

                <h3 className="text-base font-bold text-foreground leading-snug">{col.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{col.summaryNote}</p>

                <div className="flex items-center gap-3 text-[11px] text-muted-foreground pt-1">
                  <span>
                    <strong className="text-foreground tabular-nums">{shareCount}</strong> shares
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
                    <Sparkles className="size-3" />
                    {openTotal} prospect views
                  </span>
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!selectedLead || isLeadDndBlocked}
                    onClick={() => void handleTrackedWhatsAppShare(col.id)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <MessageSquare className="size-3.5" />
                    WhatsApp (Tracked)
                  </button>
                  <button
                    type="button"
                    disabled={!selectedLead}
                    onClick={() => void handleCopyTrackedLink(col.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-45 cursor-pointer"
                  >
                    {copiedId === col.id ? (
                      <Check className="size-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                    {copiedId === col.id ? 'Copied' : 'Copy Link'}
                  </button>
                </div>

                <a
                  href={col.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                >
                  <ExternalLink className="size-3" />
                  Open Direct Asset URL
                </a>
              </div>
            </article>
          );
        })}
      </div>

      {activeCollaterals.length === 0 && (
        <div className="card-base p-10 text-center space-y-2">
          <FolderKanban className="mx-auto size-8 text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">No collaterals match your filter</p>
        </div>
      )}
    </div>
  );
};

export default CollateralVaultPage;
