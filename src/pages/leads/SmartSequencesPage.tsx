import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Layers,
  MessageSquare,
  Package,
  Phone,
  PhoneCall,
  Plus,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { LEAD_BUSINESS_PROFILES } from '../../lib/leadsEngine';
import { formatINR } from '../../lib/currencyFormat';
import type { AcquisitionSequenceStep } from '../../types';
import Spinner from '../../components/ui/Spinner';

const CHANNEL_ICON: Record<AcquisitionSequenceStep['channel'], React.ComponentType<{ className?: string }>> = {
  Call: Phone,
  WhatsApp: MessageSquare,
  'Sample Kit': Package,
};

export const SmartSequencesPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    leads,
    sequences,
    createSequence,
    enrollLeadsInSequence,
    advanceLeadSequenceStep,
  } = useLeads();
  const { addToast } = useToast();

  const [selectedSeqId, setSelectedSeqId] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newProfile, setNewProfile] = useState<string>(LEAD_BUSINESS_PROFILES[0]);
  const [step1Title, setStep1Title] = useState('Speed-to-Lead Qualification Call');
  const [step2Title, setStep2Title] = useState('Send Segment PTR/PTS & USPs on WhatsApp');
  const [step3Title, setStep3Title] = useState('Dispatch Visual Aid + Sample Kit');
  const [step4Title, setStep4Title] = useState('Closing Call & 72h Monopoly Soft-Lock');
  const [isCreating, setIsCreating] = useState(false);

  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollLeadId, setEnrollLeadId] = useState('');

  const activeSequence = useMemo(
    () => sequences.find((s) => s.id === selectedSeqId) || sequences[0] || null,
    [sequences, selectedSeqId],
  );

  const enrolledBySequence = useMemo(() => {
    const map = new Map<string, typeof leads>();
    for (const seq of sequences) {
      map.set(
        seq.id,
        leads.filter((l) => l.sequenceId === seq.id && l.stage !== 'Lost'),
      );
    }
    return map;
  }, [sequences, leads]);

  const unEnrolledActiveLeads = useMemo(
    () => leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost' && !l.sequenceId),
    [leads],
  );

  const activeEnrolledLeads = activeSequence
    ? enrolledBySequence.get(activeSequence.id) || []
    : [];

  const handleCreateSequence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      addToast('Sequence name is required.', 'error');
      return;
    }
    setIsCreating(true);
    try {
      const steps: AcquisitionSequenceStep[] = [
        { step: 1, day: 0, channel: 'Call', title: step1Title.trim(), goal: 'Qualify license & territory' },
        { step: 2, day: 1, channel: 'WhatsApp', title: step2Title.trim(), goal: 'Share matched rate card & USPs' },
        { step: 3, day: 3, channel: 'Sample Kit', title: step3Title.trim(), goal: 'Courier sample box & visual aid' },
        { step: 4, day: 5, channel: 'Call', title: step4Title.trim(), goal: 'Lock district & close opening indent' },
      ];
      const created = await createSequence({
        name: newName.trim(),
        targetProfile: newProfile,
        steps,
      });
      setSelectedSeqId(created.id);
      setNewName('');
      setCreateOpen(false);
      addToast(`Created cadence "${created.name}"`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to create sequence', 'error');
    } finally {
      setIsCreating(false);
    }
  };

  const handleEnrollLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSequence || !enrollLeadId) return;
    await enrollLeadsInSequence([enrollLeadId], activeSequence.id);
    setEnrollLeadId('');
    setEnrollOpen(false);
    addToast(`Enrolled prospect into ${activeSequence.name}`, 'success');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Smart Sequences</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Structured multi-touch Call, WhatsApp &amp; Sample Kit cadences built for Indian PCD franchise conversion
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSequence && (
            <button
              type="button"
              onClick={() => setEnrollOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <Users className="size-3.5 text-primary" />
              Enroll Prospect
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="size-4" />
            New Cadence
          </button>
        </div>
      </div>

      {/* Sequence Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {sequences.map((seq) => {
          const enrolled = enrolledBySequence.get(seq.id) || [];
          const converted = enrolled.filter((l) => l.stage === 'Converted').length;
          const active = activeSequence?.id === seq.id;
          return (
            <button
              key={seq.id}
              type="button"
              onClick={() => setSelectedSeqId(seq.id)}
              className={`card-base p-4 text-left space-y-2.5 transition-all cursor-pointer ${
                active ? 'ring-2 ring-primary' : 'hover:border-primary/40'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="rounded-full bg-purple-500/15 px-2.5 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                  {seq.targetProfile}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {seq.steps.length} Steps
                </span>
              </div>
              <h2 className="text-sm font-bold text-foreground leading-snug">{seq.name}</h2>
              <div className="flex items-center justify-between text-xs pt-1 border-t border-border">
                <span className="text-muted-foreground">
                  <strong className="text-foreground tabular-nums">{enrolled.length}</strong> Enrolled
                </span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {converted} Converted
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Sequence Playbook & Enrolled Prospects */}
      {activeSequence && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Step Blueprint */}
          <section className="card-base lg:col-span-5 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Layers className="size-4 text-purple-500" />
                  {activeSequence.name}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Target Profile: {activeSequence.targetProfile}
                </p>
              </div>
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                Active
              </span>
            </div>

            <div className="space-y-2.5">
              {activeSequence.steps.map((step) => {
                const Icon = CHANNEL_ICON[step.channel] || Phone;
                return (
                  <div
                    key={step.step}
                    className="rounded-xl border border-border bg-muted/25 p-3 flex items-start gap-3"
                  >
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-info-soft text-primary font-bold text-xs">
                      <Icon className="size-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
                          Step {step.step} · Day {step.day} · {step.channel}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-foreground mt-0.5">{step.title}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{step.goal}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Enrolled Leads Table */}
          <section className="card-base lg:col-span-7 overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">
                Prospects Running This Cadence ({activeEnrolledLeads.length})
              </h3>
              <span className="text-xs text-muted-foreground">Click Dial to execute next touch</span>
            </div>

            <div className="divide-y divide-border">
              {activeEnrolledLeads.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <Sparkles className="mx-auto size-7 text-muted-foreground" />
                  <p className="text-xs text-muted-foreground">
                    No prospects currently enrolled in this cadence.
                  </p>
                </div>
              ) : (
                activeEnrolledLeads.map((lead) => {
                  const totalSteps = activeSequence.steps.length || 1;
                  const currentStep = Math.min(totalSteps, Math.max(1, lead.sequenceStep || 1));
                  const pct = Math.round((currentStep / totalSteps) * 100);
                  return (
                    <div
                      key={lead.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/25"
                    >
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-foreground">{lead.firmName}</span>
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                            {lead.leadCode}
                          </span>
                          <span className="rounded-full bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300 tabular-nums">
                            Step {currentStep}/{totalSteps}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {lead.district}, {lead.state} · {lead.assignedTo} · Est.{' '}
                          <span className="font-mono font-semibold text-foreground">
                            {formatINR(lead.expectedFirstOrderValue)}
                          </span>
                        </p>
                        <div className="w-full max-w-xs h-1.5 rounded-full bg-muted overflow-hidden">
                          <div className="h-full bg-purple-600 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {lead.stage !== 'Converted' && currentStep < totalSteps && (
                          <button
                            type="button"
                            onClick={() => void advanceLeadSequenceStep(lead.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                          >
                            <CheckCircle2 className="size-3.5 text-emerald-500" />
                            Mark Step Done
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigate(`/leads/call-mode?leadId=${lead.id}`)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                        >
                          <PhoneCall className="size-3.5" />
                          Dial
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* New Sequence Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold text-foreground">Create Outreach Sequence</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSequence} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Cadence Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Q1 Hospital Supplier 7-Day Blitz"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Target Business Profile</label>
                <select
                  value={newProfile}
                  onChange={(e) => setNewProfile(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                >
                  {LEAD_BUSINESS_PROFILES.map((bp) => (
                    <option key={bp} value={bp}>
                      {bp}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2 border-t border-border pt-2">
                <p className="font-bold text-foreground">4-Step Blueprint</p>
                <input
                  type="text"
                  value={step1Title}
                  onChange={(e) => setStep1Title(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-foreground"
                />
                <input
                  type="text"
                  value={step2Title}
                  onChange={(e) => setStep2Title(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-foreground"
                />
                <input
                  type="text"
                  value={step3Title}
                  onChange={(e) => setStep3Title(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-foreground"
                />
                <input
                  type="text"
                  value={step4Title}
                  onChange={(e) => setStep4Title(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-foreground"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-border px-3 py-2 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                >
                  {isCreating ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
                  Create Sequence
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Enroll Prospect Modal */}
      {enrollOpen && activeSequence && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setEnrollOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold text-foreground">
                Enroll Prospect in {activeSequence.name}
              </h3>
              <button
                type="button"
                onClick={() => setEnrollOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleEnrollLead} className="space-y-3 text-xs">
              <select
                value={enrollLeadId}
                onChange={(e) => setEnrollLeadId(e.target.value)}
                required
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              >
                <option value="">Select active prospect...</option>
                {(unEnrolledActiveLeads.length > 0
                  ? unEnrolledActiveLeads
                  : leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost')
                ).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.firmName} ({l.district}, {l.state})
                  </option>
                ))}
              </select>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEnrollOpen(false)}
                  className="rounded-lg border border-border px-3 py-2 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                >
                  Enroll Prospect
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SmartSequencesPage;
