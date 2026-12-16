import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  FolderKanban,
  MessageSquare,
  Plus,
  Settings2,
  ShieldAlert,
  Swords,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { BATTLECARD_CATEGORIES } from '../../lib/leadsEngine';
import { buildWhatsAppUrl } from '../../utils';
import type { AcquisitionBattlecard, BattlecardCategory, Lead } from '../../types';

interface BattlecardsStripProps {
  onAddProofToPitch: (snippet: string) => void;
}

export const CallModeBattlecardsPanel: React.FC<BattlecardsStripProps> = ({
  onAddProofToPitch,
}) => {
  const navigate = useNavigate();
  const { enterpriseRole, selectWorkspace } = useAuth();
  const { battlecards } = useLeads();

  const [category, setCategory] = useState<'All' | BattlecardCategory>('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const activeCards = useMemo(
    () =>
      battlecards
        .filter((b) => b.isActive && (category === 'All' || b.category === category))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [battlecards, category],
  );

  return (
    <section className="card-base p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
          <Swords className="size-3.5 text-rose-500" />
          Objection Counter-Pitch Battlecards
        </h2>
        {enterpriseRole === 'super_admin' && (
          <button
            type="button"
            onClick={() => {
              selectWorkspace('partner_crm');
              navigate('/admin?tab=battlecards');
            }}
            className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline cursor-pointer"
          >
            <Settings2 className="size-3" />
            Manage
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setCategory('All')}
          className={`rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer ${
            category === 'All'
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted/60 text-muted-foreground hover:text-foreground'
          }`}
        >
          All
        </button>
        {BATTLECARD_CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer ${
              category === c
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            {c === 'Price / Rate Comparison'
              ? 'Price / Rate'
              : c === 'Credit Terms Demand'
              ? 'Credit Terms'
              : c === 'Competitor Brand Switch'
              ? 'Competitor'
              : c === 'Drug License / GST Delay'
              ? 'DL Delay'
              : 'Monopoly'}
          </button>
        ))}
      </div>

      <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1 custom-scrollbar">
        {activeCards.map((card: AcquisitionBattlecard) => {
          const isOpen = expandedId === card.id;
          return (
            <div
              key={card.id}
              className="rounded-lg border border-border bg-muted/25 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setExpandedId(isOpen ? null : card.id)}
                className="w-full px-3 py-2 flex items-start justify-between gap-2 text-left hover:bg-muted/50 cursor-pointer"
              >
                <div className="min-w-0">
                  <span className="inline-block rounded bg-amber-500/15 px-1.5 py-0.2 text-[9px] font-bold text-amber-800 dark:text-amber-300 mb-0.5">
                    {card.category}
                  </span>
                  <p className="text-xs font-bold text-foreground leading-snug flex items-start gap-1">
                    <ShieldAlert className="size-3 shrink-0 text-amber-500 mt-0.5" />
                    <span>{card.objectionTrigger}</span>
                  </p>
                </div>
                {isOpen ? (
                  <ChevronUp className="size-3.5 shrink-0 text-muted-foreground mt-1" />
                ) : (
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground mt-1" />
                )}
              </button>

              {isOpen && (
                <div className="border-t border-border bg-card/70 px-3 py-2.5 space-y-2 text-[11px]">
                  <ul className="list-disc pl-4 space-y-1 text-foreground/90">
                    {card.counterTalkingPoints.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                  <div className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-emerald-800 dark:text-emerald-200">
                    <strong>Proof:</strong> {card.commercialProof}
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddProofToPitch(card.whatsappProofSnippet)}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                  >
                    <Plus className="size-3" />
                    Add Proof to WhatsApp
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};

interface QuickCollateralDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead;
}

export const QuickCollateralDrawer: React.FC<QuickCollateralDrawerProps> = ({
  isOpen,
  onClose,
  lead,
}) => {
  const { collaterals, shareCollateralWithLead, logLeadWhatsApp } = useLeads();
  const { addToast } = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const isDndBlocked = lead.doNotDisturb || !lead.whatsappOptIn;
  const activeCols = collaterals.filter((c) => c.isActive);

  const handleWhatsAppShare = async (colId: string) => {
    if (isDndBlocked) {
      addToast('WhatsApp blocked per DPDP Opt-Out / DND policy.', 'error');
      return;
    }
    const col = activeCols.find((c) => c.id === colId);
    if (!col) return;
    const { shareUrl } = await shareCollateralWithLead({
      collateralId: col.id,
      leadId: lead.id,
      sharedVia: 'WhatsApp',
    });
    const body = `${col.whatsappCaption}\n${shareUrl}\n\n— ${lead.assignedTo}, Madrosc Pharma`;
    const url = buildWhatsAppUrl(lead.whatsappNumber || lead.phoneNormalized, body);
    await logLeadWhatsApp({
      leadId: lead.id,
      templateName: `Collateral: ${col.title}`,
      renderedBody: body,
      activityType: 'WhatsApp Pitch',
      outcome: 'Tracked Collateral Sent',
    });
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    addToast(`Tracked collateral shared with ${lead.firmName}.`, 'success');
  };

  const handleCopy = async (colId: string) => {
    const { shareUrl } = await shareCollateralWithLead({
      collateralId: colId,
      leadId: lead.id,
      sharedVia: 'Link Copy',
    });
    await navigator.clipboard.writeText(shareUrl);
    setCopiedId(colId);
    setTimeout(() => setCopiedId(null), 1500);
    addToast('Tracked link copied.', 'success');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <FolderKanban className="size-4 text-primary" />
            <div>
              <h3 className="text-sm font-bold text-foreground">Quick-Share Collateral Vault</h3>
              <p className="text-[11px] text-muted-foreground">
                Tracked share links for {lead.firmName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {activeCols.map((col) => (
            <div key={col.id} className="rounded-xl border border-border bg-muted/25 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                  <FileText className="size-3" />
                  {col.collateralType}
                </span>
                <span className="text-[10px] font-semibold text-muted-foreground">{col.segment}</span>
              </div>
              <p className="text-xs font-bold text-foreground">{col.title}</p>
              <p className="text-[11px] text-muted-foreground">{col.summaryNote}</p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDndBlocked}
                  onClick={() => void handleWhatsAppShare(col.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 cursor-pointer"
                >
                  <MessageSquare className="size-3" />
                  WhatsApp (Tracked)
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(col.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                >
                  {copiedId === col.id ? (
                    <Check className="size-3 text-emerald-500" />
                  ) : (
                    <Copy className="size-3" />
                  )}
                  Copy
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
