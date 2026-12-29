import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRightLeft,
  Award,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquare,
  Package,
  Phone,
  PhoneCall,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useUserPermissions } from '../../hooks/useUserPermissions';
import { useToast } from '../../contexts/ToastContext';
import { canActorTransferLead } from '../../lib/leadTransferEngine';
import { ReactivateDeadLeadModal } from './ReactivateDeadLeadModal';
import { TransferLeadsModal } from './TransferLeadsModal';
import {
  getMonopolyHoldStatus,
  getSlaStatus,
  LEAD_LOST_REASONS,
  LEAD_STAGES,
  LEAD_WHATSAPP_TEMPLATES,
  renderLeadWhatsAppTemplate,
} from '../../lib/leadsEngine';
import { formatINR } from '../../lib/currencyFormat';
import { buildWhatsAppUrl } from '../../utils';
import type {
  DeadReasonCategory,
  DeadReasonCode,
  Lead,
  LeadDeliveryStatus,
  LeadKitType,
  LeadLostReason,
  LeadStage,
} from '../../types';
import { TerritoryStatusPill } from './TerritoryStatusPill';
import { ControlledDeadReasonPicker } from './DeadReasonPicker';
import { getDeadReasonMeta } from '../../lib/superAdminIntelligenceEngine';
import Spinner from '../ui/Spinner';

interface LeadDossierDrawerProps {
  leadId: string | null;
  onClose: () => void;
  onOpenConvert: (lead: Lead) => void;
}

type DossierTab = 'timeline' | 'whatsapp' | 'samples';

const CALL_OUTCOMES = [
  'Connected · Interested',
  'Callback Requested',
  'Price List Requested',
  'Sample Kit Requested',
  'Busy / No Answer',
  'Not Interested',
] as const;

const KIT_TYPES: LeadKitType[] = [
  'Product Catalogue & Price List',
  'Visual Aid + Product Samples',
  'Complete PCD Starter Kit',
];

const COURIER_PARTNERS = ['Blue Dart', 'DTDC', 'Delhivery', 'Trackon', 'India Post Speed'] as const;

export const LeadDossierDrawer: React.FC<LeadDossierDrawerProps> = ({
  leadId,
  onClose,
  onOpenConvert,
}) => {
  const navigate = useNavigate();
  useApp();
  const { user, userDisplayName, enterpriseRole } = useAuth();
  const { isSuperAdmin, hasAuthority } = useUserPermissions();
  const {
    leads,
    leadActivities,
    sampleDispatches,
    companyPitchAssets,
    getDistrictAvailability,
    logLeadCall,
    logLeadWhatsApp,
    updateLeadStage,
    reserveLeadMonopoly,
    releaseLeadMonopoly,
    dispatchSampleKit,
    updateSampleDispatchStatus,
    toggleLeadDndOptOut,
  } = useLeads();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<DossierTab>('timeline');
  const [callOutcome, setCallOutcome] = useState<string>(CALL_OUTCOMES[0]);
  const [callNotes, setCallNotes] = useState('');
  const [nextFollowupDate, setNextFollowupDate] = useState('');
  const [lostReason, setLostReason] = useState<LeadLostReason>('Price / Margin Mismatch');
  const [deadReasonCode, setDeadReasonCode] = useState<DeadReasonCode>('price_rate_high');
  const [deadReasonCategory, setDeadReasonCategory] = useState<DeadReasonCategory>('commercial_loss');
  const [deadNote, setDeadNote] = useState('');
  const [pendingLostConfirm, setPendingLostConfirm] = useState(false);
  const [isLoggingCall, setIsLoggingCall] = useState(false);
  const [isUpdatingLock, setIsUpdatingLock] = useState(false);
  const [isTogglingDnd, setIsTogglingDnd] = useState(false);

  const [selectedTplId, setSelectedTplId] = useState<string>(LEAD_WHATSAPP_TEMPLATES[0].id);
  const [customWaMessage, setCustomWaMessage] = useState<string>('');

  const [kitType, setKitType] = useState<LeadKitType>('Visual Aid + Product Samples');
  const [courierPartner, setCourierPartner] = useState<string>('Blue Dart');
  const [awbNumber, setAwbNumber] = useState('');
  const [isDispatching, setIsDispatching] = useState(false);
  const [isReactivateOpen, setIsReactivateOpen] = useState(false);
  const [isTransferOpen, setIsTransferOpen] = useState(false);

  const transferActor = useMemo(
    () => ({
      email: user?.email,
      displayName: userDisplayName,
      isSuperAdmin,
      enterpriseRole,
      canReassignOwn: hasAuthority('can_reassign_leads'),
      canTransferTeam: hasAuthority('can_transfer_team_leads'),
    }),
    [user?.email, userDisplayName, isSuperAdmin, enterpriseRole, hasAuthority],
  );

  const lead = useMemo(() => leads.find((l) => l.id === leadId) || null, [leads, leadId]);
  const activities = useMemo(
    () => (lead ? leadActivities.filter((a) => a.leadId === lead.id) : []),
    [leadActivities, lead],
  );
  const dispatches = useMemo(
    () => (lead ? sampleDispatches.filter((d) => d.leadId === lead.id) : []),
    [sampleDispatches, lead],
  );

  if (!lead) return null;

  const isConverted = lead.stage === 'Converted';
  const isDead = lead.stage === 'Lost';
  const transferPerm = canActorTransferLead(lead, transferActor);
  const availability = getDistrictAvailability(lead.state, lead.district);
  const hold = getMonopolyHoldStatus(lead);
  const sla = getSlaStatus(lead);

  const activeTemplate =
    LEAD_WHATSAPP_TEMPLATES.find((t) => t.id === selectedTplId) || LEAD_WHATSAPP_TEMPLATES[0];
  const previewWaBody =
    customWaMessage || renderLeadWhatsAppTemplate(activeTemplate.body, lead);

  const handleLogCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isConverted || isLoggingCall) return;
    setIsLoggingCall(true);
    try {
      await logLeadCall({
        leadId: lead.id,
        outcome: callOutcome,
        notes: callNotes.trim() || `${callOutcome} logged.`,
        nextFollowupAt: nextFollowupDate ? new Date(nextFollowupDate).toISOString() : undefined,
      });
      setCallNotes('');
      setNextFollowupDate('');
      addToast('Call touchpoint logged & Speed-to-Lead updated.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to log call', 'error');
    } finally {
      setIsLoggingCall(false);
    }
  };

  const handleStageSelect = async (nextStage: LeadStage) => {
    if (isConverted) return;
    if (nextStage === 'Converted') {
      onOpenConvert(lead);
      return;
    }
    if (nextStage === 'Monopoly Reserved') {
      await handleToggleMonopolyLock();
      return;
    }
    if (nextStage === 'Lost') {
      setPendingLostConfirm(true);
      return;
    }
    setPendingLostConfirm(false);
    try {
      await updateLeadStage(lead.id, nextStage, null);
      addToast(`Stage moved to ${nextStage}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Unable to update stage', 'error');
    }
  };

  const handleConfirmLostDossier = async () => {
    if (!lead) return;
    try {
      const meta = getDeadReasonMeta(deadReasonCode, deadReasonCategory);
      await updateLeadStage(lead.id, 'Lost', (lostReason || meta.legacyLostReason) as LeadLostReason, {
        deadReasonCategory,
        deadReasonCode,
        deadNote: deadNote.trim() || null,
      });
      setPendingLostConfirm(false);
      setDeadNote('');
      addToast(`Marked Dead / Lost (${meta.label})`, 'info');
    } catch (err: any) {
      addToast(err?.message || 'Unable to update stage', 'error');
    }
  };

  const handleToggleMonopolyLock = async () => {
    if (isConverted || isUpdatingLock) return;
    setIsUpdatingLock(true);
    try {
      if (lead.stage === 'Monopoly Reserved') {
        await releaseLeadMonopoly(lead.id);
        addToast(`Released Monopoly soft-lock on ${lead.district}.`, 'info');
      } else {
        await reserveLeadMonopoly(lead.id, 72);
        addToast(`72-hour Monopoly soft-lock reserved for ${lead.district}, ${lead.state}!`, 'success');
      }
    } catch (err: any) {
      addToast(err?.message || 'Unable to update Monopoly lock', 'error');
    } finally {
      setIsUpdatingLock(false);
    }
  };

  const whatsappBlocked = lead.doNotDisturb || !lead.whatsappOptIn;

  const handleToggleDnd = async () => {
    if (isTogglingDnd) return;
    setIsTogglingDnd(true);
    try {
      const nextDnd = !lead.doNotDisturb;
      await toggleLeadDndOptOut(
        lead.id,
        nextDnd,
        nextDnd ? 'Marked Opt-Out / DND from 360 Dossier' : null,
      );
      addToast(
        nextDnd
          ? `${lead.firmName} marked Do Not Disturb. WhatsApp locked.`
          : `WhatsApp opt-in restored for ${lead.firmName}.`,
        nextDnd ? 'info' : 'success',
      );
    } catch (err: any) {
      addToast(err?.message || 'Unable to update consent status', 'error');
    } finally {
      setIsTogglingDnd(false);
    }
  };

  const handleSendWhatsApp = async () => {
    if (whatsappBlocked) {
      addToast('WhatsApp blocked: prospect opted out / Do Not Disturb (DPDP policy).', 'error');
      return;
    }
    const url = buildWhatsAppUrl(lead.whatsappNumber || lead.phoneNormalized, previewWaBody);
    if (!url) {
      addToast('Valid mobile number required for WhatsApp.', 'error');
      return;
    }
    try {
      await logLeadWhatsApp({
        leadId: lead.id,
        templateName: activeTemplate.name,
        renderedBody: previewWaBody,
        activityType: activeTemplate.activityType,
        outcome: activeTemplate.outcome,
      });
      window.open(url, '_blank', 'noopener,noreferrer');
      addToast(`WhatsApp (${activeTemplate.name}) opened & logged.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to log WhatsApp pitch', 'error');
    }
  };

  const handleDispatchKit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isConverted || isDispatching) return;
    setIsDispatching(true);
    try {
      await dispatchSampleKit({
        leadId: lead.id,
        kitType,
        courierPartner,
        awbNumber: awbNumber.trim() || undefined,
      });
      setAwbNumber('');
      addToast(`Sample Kit dispatched via ${courierPartner}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to log sample dispatch', 'error');
    } finally {
      setIsDispatching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="border-b border-border px-6 py-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] font-bold text-foreground">
                  {lead.leadCode}
                </span>
                <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                  {lead.stage}
                </span>
                <TerritoryStatusPill availability={availability} />
                <span
                  title={`Consent via ${lead.consentSource} (${new Date(lead.consentCapturedAt).toLocaleDateString('en-IN')})`}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    whatsappBlocked
                      ? 'border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300'
                      : 'border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {whatsappBlocked ? <ShieldAlert className="size-3" /> : <ShieldCheck className="size-3" />}
                  {whatsappBlocked ? 'Opt-Out / DND' : `DPDP Opt-In · ${lead.consentSource}`}
                </span>
                {!isConverted && (
                  <button
                    type="button"
                    disabled={isTogglingDnd}
                    onClick={handleToggleDnd}
                    className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-semibold text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                  >
                    {whatsappBlocked ? 'Restore Opt-In' : 'Mark DND'}
                  </button>
                )}
                {transferPerm.allowed && !isConverted && (
                  <button
                    type="button"
                    onClick={() => setIsTransferOpen(true)}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-info-soft px-2 py-0.5 text-[10px] font-bold text-primary hover:opacity-90 cursor-pointer"
                  >
                    <ArrowRightLeft className="size-2.5" />
                    Transfer Lead
                  </button>
                )}
                {lead.transferredFrom && (
                  <span className="rounded-full border border-slate-300/70 dark:border-slate-700 bg-muted/60 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    From {lead.transferredFrom}
                  </span>
                )}
              </div>
              <h2 className="mt-1.5 text-xl font-bold text-foreground truncate">{lead.firmName}</h2>
              <p className="text-xs text-muted-foreground">
                {lead.contactPerson} · <span className="font-mono">{lead.phoneNormalized}</span> · {lead.district}, {lead.state} · Source: {lead.source}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
            >
              <X className="size-5" />
            </button>
          </div>

          {isConverted ? (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-semibold">
                <Lock className="size-4 shrink-0" />
                Converted &amp; Locked (Read-Only) · Handed over to {lead.allocatedCrmExecutive || 'Partner CRM'}
              </span>
              <span className="font-mono text-[11px]">
                {lead.convertedAt ? new Date(lead.convertedAt).toLocaleDateString('en-IN') : ''}
              </span>
            </div>
          ) : isDead ? (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800/80 bg-rose-50/85 dark:bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-900 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="flex items-center gap-1.5 font-bold">
                  <Lock className="size-3.5 shrink-0" />
                  Dead Leads Vault (Excluded from Active Calling Loops)
                  {lead.pendingReinquiryAlert && (
                    <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                      Pending Re-Inquiry Alert
                    </span>
                  )}
                </p>
                <p className="text-[11px] opacity-90">
                  Reason: <strong>{getDeadReasonMeta(lead.deadReasonCode, lead.deadReasonCategory).label}</strong>
                  {lead.markedDeadAt ? ` · Marked ${new Date(lead.markedDeadAt).toLocaleDateString('en-IN')}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsReactivateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs cursor-pointer"
              >
                <RotateCcw className="size-3.5" />
                Reactivate Lead
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md border border-border bg-muted/50 px-2.5 py-1 font-medium">
                  Est. 1st Order: <strong className="font-mono">{formatINR(lead.expectedFirstOrderValue)}</strong>
                </span>
                <span
                  className={`rounded-md border px-2.5 py-1 font-semibold ${
                    sla.tone === 'rose'
                      ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                      : sla.tone === 'amber'
                      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-border bg-muted/50 text-foreground'
                  }`}
                >
                  {sla.label}
                </span>
                {availability && (availability.activeLeadCount ?? 0) > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-200">
                    {availability.activeLeadCount} Active {availability.activeLeadCount === 1 ? 'Inquiry' : 'Inquiries'} in District
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/leads/call-mode?leadId=${lead.id}`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-info-soft px-3 py-1.5 text-xs font-semibold text-primary hover:opacity-90 cursor-pointer"
                >
                  <PhoneCall className="size-3.5" />
                  Dial in Call Mode
                </button>
                <button
                  type="button"
                  onClick={() => onOpenConvert(lead)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-xs cursor-pointer"
                >
                  <ShieldCheck className="size-3.5" />
                  Convert to Franchise Partner
                </button>
              </div>
            </div>
          )}

          {/* Tabs */}
          <div className="flex gap-1 border-t border-border pt-3">
            {[
              { id: 'timeline', label: 'Pitch & Activity Timeline', icon: Phone },
              { id: 'whatsapp', label: '1-Click WhatsApp Pitch', icon: MessageSquare },
              { id: 'samples', label: `Sample Kits (${dispatches.length})`, icon: Package },
            ].map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as DossierTab)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <Icon className="size-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {activeTab === 'timeline' && (
            <>
              {/* Demanding Molecules, Readiness Score & Admin Company USPs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-border bg-muted/25 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold uppercase tracking-wider text-muted-foreground">
                      Demanded Molecules
                    </span>
                    <span className="rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-bold text-primary tabular-nums">
                      Readiness {lead.readinessScore}/100
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {lead.demandedMolecules.length === 0 ? (
                      <span className="text-[11px] text-muted-foreground">
                        {lead.interestedSegments.join(', ') || 'General'}
                      </span>
                    ) : (
                      lead.demandedMolecules.map((mol) => (
                        <span
                          key={mol}
                          className="rounded-full border border-primary/30 bg-info-soft px-2 py-0.5 text-[10px] font-semibold text-primary"
                        >
                          {mol}
                        </span>
                      ))
                    )}
                  </div>
                  {lead.demandNotes && (
                    <p className="text-[11px] text-muted-foreground">{lead.demandNotes}</p>
                  )}
                </div>

                <div className="rounded-xl border border-border bg-muted/25 p-3.5 space-y-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    <Award className="size-3.5 text-indigo-500" />
                    Madrosc USPs ({companyPitchAssets.filter((a) => a.isActive && a.assetType === 'USP').length})
                  </span>
                  <ul className="space-y-1 text-[11px]">
                    {companyPitchAssets
                      .filter((a) => a.isActive && a.assetType === 'USP')
                      .slice(0, 4)
                      .map((u) => (
                        <li key={u.id} className="flex items-center gap-1.5 text-foreground">
                          <CheckCircle2 className="size-3 shrink-0 text-emerald-500" />
                          <span className="truncate font-medium">{u.title}</span>
                        </li>
                      ))}
                  </ul>
                </div>
              </div>

              {!isConverted && !isDead && (
                <div className="rounded-xl border border-border bg-muted/25 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Quick-Log Call &amp; Stage Control
                    </h3>
                    <div className="flex items-center gap-2">
                      <select
                        value={lead.stage}
                        onChange={(e) => handleStageSelect(e.target.value as LeadStage)}
                        className="rounded-lg border border-input bg-background px-2.5 py-1 text-xs font-semibold text-foreground"
                      >
                        {LEAD_STAGES.map((st) => (
                          <option key={st} value={st}>
                            Stage: {st === 'Lost' ? 'Dead / Lost' : st}
                          </option>
                        ))}
                      </select>
                      {lead.stage === 'Lost' && (
                        <button
                          type="button"
                          onClick={() => setPendingLostConfirm((v) => !v)}
                          className="rounded-lg border border-rose-300 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-200 cursor-pointer"
                        >
                          {getDeadReasonMeta(lead.deadReasonCode, lead.deadReasonCategory).label} · Edit
                        </button>
                      )}
                    </div>
                  </div>

                  {pendingLostConfirm && (
                    <div className="rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50/50 dark:bg-rose-950/20 p-3 space-y-2">
                      <ControlledDeadReasonPicker
                        selectedCode={deadReasonCode}
                        note={deadNote}
                        onChangeCode={(code, category, legacyReason) => {
                          setDeadReasonCode(code);
                          setDeadReasonCategory(category);
                          setLostReason(legacyReason);
                        }}
                        onChangeNote={setDeadNote}
                        compact
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPendingLostConfirm(false)}
                          className="rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleConfirmLostDossier()}
                          className="rounded-md bg-rose-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                        >
                          Confirm Dead / Lost
                        </button>
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleLogCall} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <select
                        value={callOutcome}
                        onChange={(e) => setCallOutcome(e.target.value)}
                        className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-medium text-foreground"
                      >
                        {CALL_OUTCOMES.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                      <input
                        type="datetime-local"
                        value={nextFollowupDate}
                        onChange={(e) => setNextFollowupDate(e.target.value)}
                        aria-label="Next Follow-Up"
                        className="rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={callNotes}
                      onChange={(e) => setCallNotes(e.target.value)}
                      placeholder="Call notes, field MR strength, interested molecules, scheme expectations..."
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={isLoggingCall}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
                      >
                        {isLoggingCall ? <Spinner className="size-3.5" /> : <Phone className="size-3.5" />}
                        Log Call Touchpoint
                      </button>
                    </div>
                  </form>
                </div>
              )}

              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Pre-Conversion Activity Log ({activities.length})
                </h3>
                {activities.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                    No activity logged yet. Make the first call or send a WhatsApp pitch to start the SLA clock.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activities.map((act) => (
                      <div key={act.id} className="rounded-xl border border-border bg-background/70 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-foreground">
                            {act.activityType}
                            {act.outcome ? ` · ${act.outcome}` : ''}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {act.performedBy} · {new Date(act.createdAt).toLocaleString('en-IN')}
                          </span>
                        </div>
                        {act.notes && <p className="mt-1 text-muted-foreground">{act.notes}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'whatsapp' && (
            <div className="space-y-4">
              {whatsappBlocked && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
                  <ShieldAlert className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span>
                    <strong>Prospect opted out</strong> — WhatsApp marketing blocked per DPDP &amp; Meta policy.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {LEAD_WHATSAPP_TEMPLATES.map((tpl) => {
                  const active = tpl.id === selectedTplId;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setSelectedTplId(tpl.id);
                        setCustomWaMessage(renderLeadWhatsAppTemplate(tpl.body, lead));
                      }}
                      className={`rounded-xl border p-3 text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'border-emerald-500 bg-emerald-500/10 text-foreground'
                          : 'border-border bg-background hover:bg-muted'
                      }`}
                    >
                      <p className="font-bold flex items-center gap-1.5">
                        <Sparkles className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                        {tpl.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{tpl.outcome}</p>
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  WhatsApp Message Preview (Editable Merge Tags Filled)
                </label>
                <textarea
                  rows={5}
                  value={previewWaBody}
                  onChange={(e) => setCustomWaMessage(e.target.value)}
                  className="w-full rounded-xl border border-input bg-background p-3 text-sm text-foreground"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Target WhatsApp: <strong className="font-mono">+91 {lead.whatsappNumber || lead.phoneNormalized}</strong>
                </span>
                <button
                  type="button"
                  disabled={whatsappBlocked}
                  onClick={handleSendWhatsApp}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Send className="size-3.5" />
                  Send via WhatsApp &amp; Auto-Log
                </button>
              </div>
            </div>
          )}

          {activeTab === 'samples' && (
            <div className="space-y-4">
              {!isConverted && (
                <form onSubmit={handleDispatchKit} className="rounded-xl border border-border bg-muted/25 p-4 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Dispatch Visual Aid / Sample Kit
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <select
                      value={kitType}
                      onChange={(e) => setKitType(e.target.value as LeadKitType)}
                      className="rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                    >
                      {KIT_TYPES.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                    <select
                      value={courierPartner}
                      onChange={(e) => setCourierPartner(e.target.value)}
                      className="rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                    >
                      {COURIER_PARTNERS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={awbNumber}
                      onChange={(e) => setAwbNumber(e.target.value)}
                      placeholder="AWB / Docket #"
                      className="rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isDispatching}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                    >
                      {isDispatching ? <Spinner className="size-3.5" /> : <Truck className="size-3.5" />}
                      Log Sample Dispatch
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2.5">
                {dispatches.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                    No physical catalogues or sample kits dispatched yet.
                  </p>
                ) : (
                  dispatches.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-xl border border-border bg-background/80 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-foreground">{d.kitType}</p>
                        <p className="text-muted-foreground mt-0.5">
                          {d.courierPartner} · AWB: <span className="font-mono">{d.awbNumber || 'Pending'}</span> · {d.dispatchDate}
                        </p>
                      </div>
                      <select
                        value={d.deliveryStatus}
                        onChange={(e) =>
                          void updateSampleDispatchStatus(d.id, e.target.value as LeadDeliveryStatus)
                        }
                        className="rounded-lg border border-input bg-background px-2.5 py-1 text-xs font-semibold text-foreground"
                      >
                        {(['Packed', 'In Transit', 'Delivered', 'RTO'] as const).map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      <TransferLeadsModal
        isOpen={isTransferOpen}
        leadsToTransfer={[lead]}
        onClose={() => setIsTransferOpen(false)}
      />
      <ReactivateDeadLeadModal
        isOpen={isReactivateOpen}
        lead={lead}
        onClose={() => setIsReactivateOpen(false)}
      />
    </div>
  );
};
