import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageSquare,
  Phone,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import {
  getMonopolyHoldStatus,
  getSlaStatus,
  LEAD_STAGES,
  LEAD_WHATSAPP_TEMPLATES,
  renderLeadWhatsAppTemplate,
} from '../../lib/leadsEngine';
import { formatINR } from '../../lib/currencyFormat';
import { buildWhatsAppUrl } from '../../utils';
import type { Lead, LeadStage } from '../../types';
import { TerritoryStatusPill } from './TerritoryStatusPill';
import Spinner from '../ui/Spinner';

interface LeadFocusDialerProps {
  leads: Lead[];
  onOpenDossier: (leadId: string) => void;
  onOpenConvert: (lead: Lead) => void;
}

const DIAL_OUTCOMES = [
  'Connected · Interested',
  'Callback Requested',
  'Price List Requested',
  'Sample Kit Requested',
  'Busy / No Answer',
  'Not Interested',
] as const;

export const LeadFocusDialer: React.FC<LeadFocusDialerProps> = ({
  leads,
  onOpenDossier,
  onOpenConvert,
}) => {
  const {
    leadActivities,
    getDistrictAvailability,
    logLeadCall,
    logLeadWhatsApp,
    reserveLeadMonopoly,
  } = useLeads();
  const { addToast } = useToast();

  const [dueOnly, setDueOnly] = useState(true);
  const [cursor, setCursor] = useState(0);
  const [outcome, setOutcome] = useState<string>(DIAL_OUTCOMES[0]);
  const [notes, setNotes] = useState('');
  const [nextFollowup, setNextFollowup] = useState('');
  const [nextStage, setNextStage] = useState<LeadStage | ''>('');
  const [isSaving, setIsSaving] = useState(false);

  const dialQueue = useMemo(() => {
    const active = leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost');
    if (!dueOnly) return active;
    const urgent = active.filter((l) => {
      const sla = getSlaStatus(l);
      return l.stage === 'New' || sla.isDueToday || sla.isSlaBreached;
    });
    return urgent;
  }, [leads, dueOnly]);

  const safeIndex = dialQueue.length > 0 ? Math.min(cursor, dialQueue.length - 1) : 0;
  const currentLead = dialQueue[safeIndex] || null;

  const currentActivities = useMemo(
    () => (currentLead ? leadActivities.filter((a) => a.leadId === currentLead.id).slice(0, 5) : []),
    [leadActivities, currentLead],
  );

  const handleLogAndAdvance = async (advance: boolean) => {
    if (!currentLead || isSaving) return;
    setIsSaving(true);
    try {
      await logLeadCall({
        leadId: currentLead.id,
        outcome,
        notes: notes.trim() || `${outcome} logged via Focus Dialer.`,
        nextFollowupAt: nextFollowup ? new Date(nextFollowup).toISOString() : undefined,
        nextStage: nextStage || undefined,
      });
      setNotes('');
      setNextFollowup('');
      setNextStage('');
      addToast(`Logged call for ${currentLead.firmName}`, 'success');
      if (advance && dialQueue.length > 1) {
        setCursor((prev) => (prev + 1 < dialQueue.length ? prev + 1 : 0));
      }
    } catch (err: any) {
      addToast(err?.message || 'Failed to log call', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickWhatsApp = async (tplId: string) => {
    if (!currentLead) return;
    const tpl = LEAD_WHATSAPP_TEMPLATES.find((t) => t.id === tplId) || LEAD_WHATSAPP_TEMPLATES[0];
    const body = renderLeadWhatsAppTemplate(tpl.body, currentLead);
    const url = buildWhatsAppUrl(currentLead.whatsappNumber || currentLead.phoneNormalized, body);
    if (!url) return;
    await logLeadWhatsApp({
      leadId: currentLead.id,
      templateName: tpl.name,
      renderedBody: body,
      activityType: tpl.activityType,
      outcome: tpl.outcome,
    });
    window.open(url, '_blank', 'noopener,noreferrer');
    addToast(`WhatsApp "${tpl.name}" opened & logged.`, 'success');
  };

  if (!currentLead) {
    return (
      <div className="card-base p-10 text-center space-y-3">
        <Sparkles className="mx-auto size-8 text-emerald-600 dark:text-emerald-400" />
        <h3 className="text-lg font-bold text-foreground">
          {dueOnly ? 'Today’s SLA & Follow-Up Queue is Clear!' : 'No Active Leads to Dial'}
        </h3>
        <p className="text-sm text-muted-foreground">
          {dueOnly
            ? 'All SLA-due and scheduled follow-ups are completed. Switch to all active leads to continue outbound pitching.'
            : 'Add or import leads to begin dialing.'}
        </p>
        {dueOnly && (
          <button
            type="button"
            onClick={() => setDueOnly(false)}
            className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            Load All Active Pipeline Leads
          </button>
        )}
      </div>
    );
  }

  const availability = getDistrictAvailability(currentLead.state, currentLead.district);
  const sla = getSlaStatus(currentLead);
  const hold = getMonopolyHoldStatus(currentLead);

  return (
    <div className="space-y-4">
      {/* Queue Stepper Bar */}
      <div className="card-base px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDueOnly(true)}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              dueOnly ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            Due Today &amp; SLA Queue
          </button>
          <button
            type="button"
            onClick={() => setDueOnly(false)}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              !dueOnly ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            All Active Leads
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            Lead {safeIndex + 1} of {dialQueue.length}
          </span>
          <button
            type="button"
            disabled={dialQueue.length <= 1}
            onClick={() => setCursor((prev) => (prev - 1 + dialQueue.length) % dialQueue.length)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="size-3.5" /> Prev
          </button>
          <button
            type="button"
            disabled={dialQueue.length <= 1}
            onClick={() => setCursor((prev) => (prev + 1) % dialQueue.length)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-40 cursor-pointer"
          >
            Next <ChevronRight className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Sticky Prospect Identity Header */}
      <div className="card-base p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-bold">
                {currentLead.leadCode}
              </span>
              <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-semibold">
                {currentLead.stage}
              </span>
              <TerritoryStatusPill availability={availability} />
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  sla.tone === 'rose'
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : sla.tone === 'amber'
                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {sla.label}
              </span>
              {hold.isActiveHold && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                  <Clock className="size-3" /> {hold.label}
                </span>
              )}
            </div>

            <h2 className="text-2xl font-bold text-foreground">{currentLead.firmName}</h2>
            <p className="text-sm text-muted-foreground">
              {currentLead.contactPerson} ·{' '}
              <a
                href={`tel:+91${currentLead.phoneNormalized}`}
                className="font-mono font-semibold text-primary hover:underline"
              >
                +91 {currentLead.phoneNormalized}
              </a>{' '}
              · {currentLead.district}, {currentLead.state} · {currentLead.businessProfile}
            </p>
            <p className="text-xs text-muted-foreground">
              License: <strong>{currentLead.licenseReadiness}</strong> · Est. 1st Order:{' '}
              <strong className="font-mono">{formatINR(currentLead.expectedFirstOrderValue)}</strong> · Segments:{' '}
              {currentLead.interestedSegments.join(', ') || 'General'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenDossier(currentLead.id)}
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted cursor-pointer"
            >
              360° Dossier
            </button>
            {currentLead.stage !== 'Monopoly Reserved' && (
              <button
                type="button"
                onClick={() =>
                  void reserveLeadMonopoly(currentLead.id, 72)
                    .then(() => addToast(`72h Monopoly hold locked for ${currentLead.district}.`, 'success'))
                    .catch((e) => addToast(e?.message || 'Cannot reserve', 'error'))
                }
                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 cursor-pointer"
              >
                <Clock className="size-3.5" /> Soft-Lock 72h
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenConvert(currentLead)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <ShieldCheck className="size-3.5" /> Convert
            </button>
          </div>
        </div>

        {/* Dialer Workspace Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 border-t border-border pt-4">
          {/* Left: 1-Click Call Outcome & Follow-Up */}
          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Phone className="size-3.5 text-primary" /> Call Outcome &amp; Next Follow-Up
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {DIAL_OUTCOMES.map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setOutcome(o)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    outcome === o
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-foreground hover:bg-muted'
                  }`}
                >
                  {o}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Next Follow-Up</label>
                <input
                  type="datetime-local"
                  value={nextFollowup}
                  onChange={(e) => setNextFollowup(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Update Stage (Optional)</label>
                <select
                  value={nextStage}
                  onChange={(e) => setNextStage(e.target.value as LeadStage | '')}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                >
                  <option value="">Auto ({currentLead.stage === 'New' ? 'Qualified' : currentLead.stage})</option>
                  {LEAD_STAGES.filter((s) => s !== 'Converted').map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Summary of call, required molecules, DL status..."
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
            />

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleLogAndAdvance(false)}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted cursor-pointer"
              >
                Log Call
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleLogAndAdvance(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
              >
                {isSaving ? <Spinner className="size-3.5" /> : null}
                Log &amp; Next Lead
              </button>
            </div>
          </div>

          {/* Right: 1-Click WhatsApp Pitch + Recent History */}
          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <MessageSquare className="size-3.5 text-emerald-600 dark:text-emerald-400" /> 1-Click WhatsApp Pitch
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {LEAD_WHATSAPP_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => void handleQuickWhatsApp(tpl.id)}
                  className="inline-flex items-center justify-between gap-2 rounded-lg border border-emerald-300/60 bg-emerald-500/10 px-3 py-2 text-left text-xs font-semibold text-emerald-900 dark:border-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                >
                  <span className="truncate">{tpl.name}</span>
                  <Send className="size-3.5 shrink-0" />
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-border space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Recent Touchpoints
              </p>
              {currentActivities.length === 0 ? (
                <p className="text-xs text-muted-foreground">No prior touchpoints logged.</p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {currentActivities.map((act) => (
                    <div key={act.id} className="rounded-lg border border-border bg-background/80 px-2.5 py-1.5 text-[11px]">
                      <span className="font-semibold text-foreground">{act.activityType}</span>
                      {act.outcome ? ` · ${act.outcome}` : ''} —{' '}
                      <span className="text-muted-foreground">{act.notes}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
