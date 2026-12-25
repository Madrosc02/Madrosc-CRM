import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  FileText,
  Layers,
  MessageSquare,
  Package,
  Phone,
  PhoneCall,
  Plus,
  Rocket,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { LEAD_BUSINESS_PROFILES } from '../../lib/leadsEngine';
import { formatINR } from '../../lib/currencyFormat';
import { buildWhatsAppUrl } from '../../utils';
import { formatCallbackIst } from '../../components/common/FollowUpDateTimePicker';
import {
  buildSequenceWhatsAppText,
  computeSequenceStats,
  isLeadStepDueToday,
  isSequenceActiveLead,
  PCD_STARTER_PLAYBOOKS,
  type SequenceStarterPlaybook,
} from '../../lib/sequencePlaybooks';
import type { AcquisitionSequenceStep, Lead } from '../../types';
import Spinner from '../../components/ui/Spinner';

const CHANNEL_ICON: Record<
  AcquisitionSequenceStep['channel'],
  React.ComponentType<{ className?: string }>
> = {
  Call: Phone,
  WhatsApp: MessageSquare,
  'Sample Kit': Package,
  Proforma: FileText,
};

const CHANNEL_TONE: Record<AcquisitionSequenceStep['channel'], string> = {
  Call: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
  WhatsApp: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  'Sample Kit': 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  Proforma: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70',
};

const DEFAULT_CUSTOM_STEPS: AcquisitionSequenceStep[] = [
  { step: 1, day: 0, channel: 'Call', title: 'Speed-to-Lead Qualification Call', goal: 'Qualify license & territory' },
  { step: 2, day: 0, channel: 'WhatsApp', title: 'Send Rate & MRP Sheet + USPs', goal: 'Share Rate & MRP sheet on WhatsApp' },
  { step: 3, day: 2, channel: 'Sample Kit', title: 'Dispatch Visual Aid + Sample Kit', goal: 'Courier sample box & visual aid' },
  { step: 4, day: 4, channel: 'Proforma', title: 'Share Opening Order Proforma', goal: 'Send ready-to-confirm Proforma' },
  { step: 5, day: 5, channel: 'Call', title: 'Closing Call & 72h Monopoly Soft-Lock', goal: 'Lock district & close opening order' },
];

export const SmartSequencesPage: React.FC = () => {
  const navigate = useNavigate();
  const { userDisplayName, user } = useAuth();
  const execName = userDisplayName || user?.email?.split('@')[0] || 'Executive';

  const {
    leads,
    leadActivities,
    sampleDispatches,
    sequences,
    createSequence,
    enrollLeadsInSequence,
    advanceLeadSequenceStep,
    unenrollLeadFromSequence,
    logLeadWhatsApp,
  } = useLeads();
  const { addToast } = useToast();

  const [selectedSeqId, setSelectedSeqId] = useState<string>('');
  const [viewMode, setViewMode] = useState<'cadence' | 'due_today'>('cadence');
  const [launchingId, setLaunchingId] = useState<string | null>(null);

  // Create custom cadence modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newProfile, setNewProfile] = useState<string>(LEAD_BUSINESS_PROFILES[0]);
  const [customSteps, setCustomSteps] = useState<AcquisitionSequenceStep[]>(DEFAULT_CUSTOM_STEPS);
  const [isCreating, setIsCreating] = useState(false);

  // Bulk Enroll modal
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollSearch, setEnrollSearch] = useState('');
  const [enrollSourceFilter, setEnrollSourceFilter] = useState('All');
  const [enrollStageFilter, setEnrollStageFilter] = useState('All');
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [isEnrolling, setIsEnrolling] = useState(false);

  const activeSequence = useMemo(
    () => sequences.find((s) => s.id === selectedSeqId) || sequences[0] || null,
    [sequences, selectedSeqId],
  );

  const statsBySeqId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeSequenceStats>>();
    for (const seq of sequences) {
      map.set(seq.id, computeSequenceStats(seq, leads, leadActivities, sampleDispatches));
    }
    return map;
  }, [sequences, leads, leadActivities, sampleDispatches]);

  // Unified Due Today Execution Queue across ALL active cadences
  const dueTodayQueue = useMemo(() => {
    const seqMap = new Map(sequences.map((s) => [s.id, s]));
    return leads
      .filter((l) => l.sequenceId && seqMap.has(l.sequenceId) && isLeadStepDueToday(l))
      .map((lead) => {
        const seq = seqMap.get(lead.sequenceId!)!;
        const totalSteps = Math.max(1, seq.steps.length);
        const stepNum = Math.min(totalSteps, Math.max(1, lead.sequenceStep || 1));
        const step = seq.steps.find((s) => s.step === stepNum) || seq.steps[0];
        return { lead, seq, step, stepNum, totalSteps };
      })
      .sort((a, b) => {
        const ta = a.lead.nextFollowupAt ? new Date(a.lead.nextFollowupAt).getTime() : 0;
        const tb = b.lead.nextFollowupAt ? new Date(b.lead.nextFollowupAt).getTime() : 0;
        return ta - tb;
      });
  }, [leads, sequences]);

  const dueCounts = useMemo(() => {
    let calls = 0;
    let whatsapps = 0;
    let samples = 0;
    let proformas = 0;
    for (const item of dueTodayQueue) {
      if (item.step?.channel === 'Call') calls += 1;
      else if (item.step?.channel === 'WhatsApp') whatsapps += 1;
      else if (item.step?.channel === 'Sample Kit') samples += 1;
      else if (item.step?.channel === 'Proforma') proformas += 1;
    }
    const autoExcluded = leads.filter(
      (l) => l.sequenceId && !isSequenceActiveLead(l),
    ).length;
    return { calls, whatsapps, samples, proformas, autoExcluded };
  }, [dueTodayQueue, leads]);

  const activeEnrolledLeads = useMemo(() => {
    if (!activeSequence) return [];
    return leads
      .filter((l) => l.sequenceId === activeSequence.id && isSequenceActiveLead(l))
      .sort((a, b) => {
        const da = isLeadStepDueToday(a) ? 0 : 1;
        const db = isLeadStepDueToday(b) ? 0 : 1;
        if (da !== db) return da - db;
        return (a.sequenceStep || 1) - (b.sequenceStep || 1);
      });
  }, [activeSequence, leads]);

  const enrollSourceOptions = useMemo(() => {
    const set = new Set<string>();
    leads.forEach((l) => {
      if (l.source) set.add(l.source);
    });
    return ['All', ...Array.from(set).sort()];
  }, [leads]);

  const enrollCandidates = useMemo(() => {
    const q = enrollSearch.trim().toLowerCase();
    return leads.filter((l) => {
      if (!isSequenceActiveLead(l)) return false;
      if (activeSequence && l.sequenceId === activeSequence.id) return false;
      if (enrollSourceFilter !== 'All' && l.source !== enrollSourceFilter) return false;
      if (enrollStageFilter !== 'All' && l.stage !== enrollStageFilter) return false;
      if (q) {
        const hay = `${l.firmName} ${l.contactPerson} ${l.phoneNormalized} ${l.district || ''} ${l.state || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, activeSequence, enrollSearch, enrollSourceFilter, enrollStageFilter]);

  const handleLaunchPlaybook = async (pb: SequenceStarterPlaybook) => {
    setLaunchingId(pb.id);
    try {
      const created = await createSequence({
        name: pb.name,
        targetProfile: pb.targetProfile,
        steps: pb.steps,
      });
      setSelectedSeqId(created.id);
      addToast(`Launched "${pb.name}" playbook!`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to launch playbook.', 'error');
    } finally {
      setLaunchingId(null);
    }
  };

  const handleLaunchAllPlaybooks = async () => {
    setLaunchingId('all');
    try {
      const existingNames = new Set(sequences.map((s) => s.name.toLowerCase()));
      let count = 0;
      let firstId = '';
      for (const pb of PCD_STARTER_PLAYBOOKS) {
        if (existingNames.has(pb.name.toLowerCase())) continue;
        const created = await createSequence({
          name: pb.name,
          targetProfile: pb.targetProfile,
          steps: pb.steps,
        });
        if (!firstId) firstId = created.id;
        count += 1;
      }
      if (firstId) setSelectedSeqId(firstId);
      addToast(
        count > 0 ? `Launched ${count} starter PCD playbook(s)!` : 'All starter playbooks are already active.',
        'success',
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to launch starter playbooks.', 'error');
    } finally {
      setLaunchingId(null);
    }
  };

  const handleCreateSequence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      addToast('Sequence name is required.', 'error');
      return;
    }
    const cleanSteps = customSteps
      .filter((s) => s.title.trim())
      .map((s, idx) => ({
        ...s,
        step: idx + 1,
        day: Math.max(0, Number(s.day) || 0),
        title: s.title.trim(),
        goal: s.goal.trim() || `Execute ${s.channel} touch`,
      }))
      .sort((a, b) => a.day - b.day)
      .map((s, idx) => ({ ...s, step: idx + 1 }));

    if (cleanSteps.length === 0) {
      addToast('Add at least one step.', 'error');
      return;
    }

    setIsCreating(true);
    try {
      const created = await createSequence({
        name: newName.trim(),
        targetProfile: newProfile,
        steps: cleanSteps,
      });
      setSelectedSeqId(created.id);
      setNewName('');
      setCustomSteps(DEFAULT_CUSTOM_STEPS);
      setCreateOpen(false);
      addToast(`Created cadence "${created.name}" (${cleanSteps.length} steps)`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to create sequence', 'error');
    } finally {
      setIsCreating(false);
    }
  };

  const handleBulkEnroll = async () => {
    if (!activeSequence || selectedLeadIds.size === 0) return;
    setIsEnrolling(true);
    try {
      const ids = Array.from(selectedLeadIds);
      await enrollLeadsInSequence(ids, activeSequence.id);
      setSelectedLeadIds(new Set());
      setEnrollOpen(false);
      addToast(`Enrolled ${ids.length} prospect(s) into "${activeSequence.name}".`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to enroll prospects.', 'error');
    } finally {
      setIsEnrolling(false);
    }
  };

  const handleExecuteStepAction = async (lead: Lead, step: AcquisitionSequenceStep, isLastStep: boolean) => {
    if (step.channel === 'Call') {
      navigate(`/leads/call-mode?leadId=${lead.id}`);
      return;
    }
    if (step.channel === 'Proforma') {
      if (!isLastStep) void advanceLeadSequenceStep(lead.id);
      navigate(`/leads/proforma?leadId=${lead.id}`);
      return;
    }
    if (step.channel === 'Sample Kit') {
      if (!isLastStep) void advanceLeadSequenceStep(lead.id);
      navigate(`/leads/samples?leadId=${lead.id}`);
      return;
    }
    // WhatsApp: open pre-filled wa.me, auto-log, and advance step + schedule next alarm!
    const text = buildSequenceWhatsAppText(lead, step, execName);
    const url = buildWhatsAppUrl(lead.whatsappNumber || lead.phoneNormalized || '', text);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    try {
      await logLeadWhatsApp({
        leadId: lead.id,
        templateName: `Sequence Step ${step.step}: ${step.title}`,
        renderedBody: text,
        activityType: 'WhatsApp Pitch',
        outcome: step.title,
      });
      if (!isLastStep) {
        await advanceLeadSequenceStep(lead.id);
      }
      addToast(`WhatsApp opened, logged & step updated for ${lead.firmName}.`, 'success');
    } catch {
      addToast('WhatsApp opened (activity log skipped).', 'info');
    }
  };

  const renderStepActionButton = (lead: Lead, step: AcquisitionSequenceStep, isLastStep: boolean) => {
    if (step.channel === 'Call') {
      return (
        <button
          type="button"
          onClick={() => void handleExecuteStepAction(lead, step, isLastStep)}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
        >
          <PhoneCall className="size-3" />
          Dial
        </button>
      );
    }
    if (step.channel === 'WhatsApp') {
      return (
        <button
          type="button"
          onClick={() => void handleExecuteStepAction(lead, step, isLastStep)}
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
        >
          <MessageSquare className="size-3" />
          Send WhatsApp
        </button>
      );
    }
    if (step.channel === 'Sample Kit') {
      return (
        <button
          type="button"
          onClick={() => void handleExecuteStepAction(lead, step, isLastStep)}
          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
        >
          <Package className="size-3" />
          Dispatch Sample
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => void handleExecuteStepAction(lead, step, isLastStep)}
        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
      >
        <FileText className="size-3" />
        Open Proforma
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Smart Sequences</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Automated Call, WhatsApp (Rate &amp; MRP), Sample Kit &amp; Proforma playbooks synced with live alarms
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSequence && (
            <button
              type="button"
              onClick={() => {
                setSelectedLeadIds(new Set());
                setEnrollOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <Users className="size-3.5 text-primary" />
              Bulk Enroll
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="size-3.5" />
            New Cadence
          </button>
        </div>
      </div>

      {/* COLD-START EMPTY STATE: 3 Ready-to-Launch PCD Starter Playbooks */}
      {sequences.length === 0 ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-gradient-to-r from-[#0B2829] via-[#0F3A3C] to-[#134B4E] text-white p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
            <div className="space-y-1 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-emerald-200">
                <Sparkles className="size-3" />
                Quick Start · Ready-to-Launch PCD Playbooks
              </div>
              <h2 className="text-lg font-bold tracking-tight">
                Launch your first follow-up cadence in 1 click
              </h2>
              <p className="text-xs text-teal-100/90 leading-relaxed">
                Every cadence syncs directly with Acquisition Call Mode, WhatsApp Rate &amp; MRP sheets, Sample Kits, Proformas, and exact-time screen alarms. Leads automatically exit when Converted, Lost, or DND.
              </p>
            </div>
            <button
              type="button"
              disabled={launchingId !== null}
              onClick={() => void handleLaunchAllPlaybooks()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-emerald-50 text-[#0B2829] px-4 py-2.5 text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50 shrink-0"
            >
              {launchingId === 'all' ? <Spinner className="size-3.5" /> : <Rocket className="size-4" />}
              Launch All 3 Playbooks
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {PCD_STARTER_PLAYBOOKS.map((pb) => (
              <div
                key={pb.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-card p-5 flex flex-col justify-between gap-4 shadow-xs"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                      {pb.targetProfile}
                    </span>
                    <span className="text-[11px] font-semibold text-muted-foreground">
                      {pb.steps.length} Steps
                    </span>
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">{pb.name}</h3>
                    <p className="text-[11.5px] text-muted-foreground mt-1">{pb.tagline}</p>
                    <p className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                      Best for: {pb.bestFor}
                    </p>
                  </div>
                  <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {pb.steps.map((s) => {
                      const Icon = CHANNEL_ICON[s.channel] || Phone;
                      return (
                        <div key={s.step} className="flex items-center gap-2 text-[11px]">
                          <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold shrink-0 ${CHANNEL_TONE[s.channel]}`}>
                            <Icon className="size-2.5" />
                            D{s.day}
                          </span>
                          <span className="text-slate-700 dark:text-slate-200 truncate">{s.title}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={launchingId !== null}
                  onClick={() => void handleLaunchPlaybook(pb)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {launchingId === pb.id ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
                  Use This Playbook
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Due Today Action Strip (Unified Across All Active Cadences) */}
          <div className="bg-white dark:bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
              <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-[#0F6B54] dark:text-emerald-400" />
                Due Today:
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                <strong className="text-blue-700 dark:text-blue-400">{dueCounts.calls}</strong> Calls
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                <strong className="text-emerald-700 dark:text-emerald-400">{dueCounts.whatsapps}</strong> WhatsApps
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                <strong className="text-amber-700 dark:text-amber-400">{dueCounts.samples}</strong> Sample Kits
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                <strong className="text-indigo-700 dark:text-indigo-400">{dueCounts.proformas}</strong> Proformas
              </span>
              {dueCounts.autoExcluded > 0 && (
                <span className="text-[10.5px] text-slate-400">
                  ({dueCounts.autoExcluded} auto-exited: Converted/Lost/DND)
                </span>
              )}
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setViewMode('cadence')}
                className={`rounded-md px-2.5 py-1 cursor-pointer ${
                  viewMode === 'cadence'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                By Cadence
              </button>
              <button
                type="button"
                onClick={() => setViewMode('due_today')}
                className={`rounded-md px-2.5 py-1 cursor-pointer ${
                  viewMode === 'due_today'
                    ? 'bg-[#0F6B54] text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Due Today Queue ({dueTodayQueue.length})
              </button>
            </div>
          </div>

          {/* VIEW 1: DUE TODAY UNIFIED QUEUE */}
          {viewMode === 'due_today' ? (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-card overflow-hidden shadow-xs">
              <div className="border-b border-slate-200 dark:border-slate-800 bg-[#EBF2FC] dark:bg-slate-800/80 px-5 py-2.5 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#1E3A5F] dark:text-slate-200">
                  Today&apos;s Sequence Touches ({dueTodayQueue.length})
                </h2>
                <span className="text-[11px] text-slate-600 dark:text-slate-400">
                  Actions auto-log &amp; schedule the next step alarm
                </span>
              </div>
              {dueTodayQueue.length === 0 ? (
                <div className="p-10 text-center text-xs text-muted-foreground space-y-1.5">
                  <CheckCircle2 className="mx-auto size-7 text-emerald-500" />
                  <p className="font-semibold text-foreground">All sequence steps caught up for today!</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dueTodayQueue.map(({ lead, seq, step, stepNum, totalSteps }) => {
                    const Icon = CHANNEL_ICON[step.channel] || Phone;
                    const isLast = stepNum >= totalSteps;
                    return (
                      <div
                        key={lead.id}
                        className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-blue-50/35 dark:hover:bg-slate-800/30"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-foreground">{lead.firmName}</span>
                            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${CHANNEL_TONE[step.channel]}`}>
                              <Icon className="size-2.5" />
                              Step {stepNum}/{totalSteps} · {step.channel}
                            </span>
                            <span className="text-[10.5px] text-slate-500 font-medium">{seq.name}</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            <strong className="text-foreground">{step.title}</strong> ·{' '}
                            {lead.district && lead.state ? `${lead.district}, ${lead.state}` : 'Location Pending'} ·{' '}
                            {lead.nextFollowupAt ? formatCallbackIst(lead.nextFollowupAt) : 'Ready now'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {renderStepActionButton(lead, step, isLast)}
                          {!isLast && (
                            <button
                              type="button"
                              onClick={() => void advanceLeadSequenceStep(lead.id)}
                              className="rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                            >
                              Mark Done
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <>
              {/* Sequence Cards With Real Conversion Metrics */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {sequences.map((seq) => {
                  const st = statsBySeqId.get(seq.id)!;
                  const active = activeSequence?.id === seq.id;
                  return (
                    <button
                      key={seq.id}
                      type="button"
                      onClick={() => setSelectedSeqId(seq.id)}
                      className={`rounded-xl border bg-white dark:bg-card p-4 text-left space-y-2.5 transition-all cursor-pointer shadow-xs ${
                        active
                          ? 'border-[#0F6B54] ring-2 ring-[#0F6B54]/20'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                          {seq.targetProfile}
                        </span>
                        <span className="text-[10.5px] font-semibold text-muted-foreground tabular-nums">
                          {seq.steps.length} Steps · {st.dueTodayCount} due
                        </span>
                      </div>
                      <h2 className="text-sm font-bold text-foreground leading-snug">{seq.name}</h2>
                      <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[10.5px] tabular-nums">
                        <div>
                          <span className="text-slate-400 block text-[9.5px] uppercase">Active</span>
                          <strong className="text-foreground">{st.activeCount}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] uppercase">Conn%</span>
                          <strong className="text-blue-700 dark:text-blue-400">{st.connectedPct}%</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] uppercase">Conv</span>
                          <strong className="text-emerald-700 dark:text-emerald-400">{st.convertedCount}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] uppercase">Pipe</span>
                          <strong className="text-foreground">
                            {st.totalPipelineValue >= 100000
                              ? `₹${(st.totalPipelineValue / 100000).toFixed(1)}L`
                              : formatINR(st.totalPipelineValue)}
                          </strong>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Sequence Playbook & Active Enrolled Prospects */}
              {activeSequence && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Step Blueprint */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-card lg:col-span-5 p-4 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                      <div>
                        <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                          <Layers className="size-4 text-[#0F6B54] dark:text-emerald-400" />
                          {activeSequence.name}
                        </h3>
                        <p className="text-[11px] text-muted-foreground">
                          Profile: {activeSequence.targetProfile} · Auto-advances on Call Mode logs
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {activeSequence.steps.map((step) => {
                        const Icon = CHANNEL_ICON[step.channel] || Phone;
                        return (
                          <div
                            key={step.step}
                            className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-2.5 flex items-start gap-2.5"
                          >
                            <span className={`inline-flex size-7 shrink-0 items-center justify-center rounded-md border ${CHANNEL_TONE[step.channel]}`}>
                              <Icon className="size-3.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Step {step.step} · Day {step.day} · {step.channel}
                              </span>
                              <p className="text-xs font-bold text-foreground">{step.title}</p>
                              <p className="text-[11px] text-muted-foreground">{step.goal}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Enrolled Prospects */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-card lg:col-span-7 overflow-hidden shadow-xs">
                    <div className="border-b border-slate-200 dark:border-slate-800 bg-[#EBF2FC] dark:bg-slate-800/80 px-4 py-2.5 flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#1E3A5F] dark:text-slate-200">
                        Active Prospects ({activeEnrolledLeads.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLeadIds(new Set());
                          setEnrollOpen(true);
                        }}
                        className="text-[11px] font-bold text-[#1E3A5F] dark:text-blue-300 hover:underline cursor-pointer"
                      >
                        + Bulk Enroll
                      </button>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {activeEnrolledLeads.length === 0 ? (
                        <div className="p-10 text-center space-y-2">
                          <Users className="mx-auto size-7 text-slate-300" />
                          <p className="text-xs text-muted-foreground">
                            No active prospects running this cadence yet.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLeadIds(new Set());
                              setEnrollOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0F6B54] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            <Plus className="size-3.5" /> Enroll Prospects
                          </button>
                        </div>
                      ) : (
                        activeEnrolledLeads.map((lead) => {
                          const totalSteps = Math.max(1, activeSequence.steps.length);
                          const currentStepNum = Math.min(totalSteps, Math.max(1, lead.sequenceStep || 1));
                          const stepObj =
                            activeSequence.steps.find((s) => s.step === currentStepNum) ||
                            activeSequence.steps[0];
                          const pct = Math.round((currentStepNum / totalSteps) * 100);
                          const isLast = currentStepNum >= totalSteps;
                          const dueNow = isLeadStepDueToday(lead);

                          return (
                            <div
                              key={lead.id}
                              className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-blue-50/35 dark:hover:bg-slate-800/30"
                            >
                              <div className="min-w-0 space-y-1 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-sm text-foreground">{lead.firmName}</span>
                                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${CHANNEL_TONE[stepObj.channel]}`}>
                                    Step {currentStepNum}/{totalSteps} · {stepObj.channel}
                                  </span>
                                  {dueNow && (
                                    <span className="rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700 dark:text-rose-300">
                                      Due
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-muted-foreground">
                                  <strong className="text-foreground">{stepObj.title}</strong> ·{' '}
                                  {lead.district && lead.state ? `${lead.district}, ${lead.state}` : 'Location Pending'} ·{' '}
                                  {lead.nextFollowupAt ? formatCallbackIst(lead.nextFollowupAt) : 'No time set'}
                                </p>
                                <div className="w-full max-w-xs h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full bg-[#0F6B54] rounded-full transition-all"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {renderStepActionButton(lead, stepObj, isLast)}
                                {!isLast && (
                                  <button
                                    type="button"
                                    onClick={() => void advanceLeadSequenceStep(lead.id)}
                                    title="Mark step done & schedule next step"
                                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                                  >
                                    <CheckCircle2 className="size-3 text-emerald-500" />
                                    Done
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    void unenrollLeadFromSequence(lead.id);
                                    addToast(`Removed ${lead.firmName} from cadence.`, 'info');
                                  }}
                                  title="Remove from cadence"
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                >
                                  <X className="size-3.5" />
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
            </>
          )}
        </>
      )}

      {/* Custom Multi-Step Cadence Builder Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60">
              <h3 className="text-sm font-bold text-foreground">Create Custom Multi-Step Cadence</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSequence} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-muted-foreground">Cadence Name *</label>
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
                    <option value="All Profiles">All Profiles</option>
                    {LEAD_BUSINESS_PROFILES.map((bp) => (
                      <option key={bp} value={bp}>
                        {bp}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-foreground">Steps ({customSteps.length})</p>
                  <button
                    type="button"
                    disabled={customSteps.length >= 8}
                    onClick={() => {
                      const lastDay = customSteps[customSteps.length - 1]?.day ?? 0;
                      setCustomSteps((prev) => [
                        ...prev,
                        {
                          step: prev.length + 1,
                          day: lastDay + 2,
                          channel: 'Call',
                          title: '',
                          goal: '',
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="size-3" /> Add Step
                  </button>
                </div>

                {customSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30 p-2 items-center"
                  >
                    <div className="col-span-2">
                      <label className="text-[9.5px] font-semibold text-slate-400">Day</label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={step.day}
                        onChange={(e) =>
                          setCustomSteps((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, day: Math.max(0, Number(e.target.value) || 0) } : s,
                            ),
                          )
                        }
                        className="w-full rounded border border-input bg-background px-2 py-1 text-xs font-mono"
                      />
                    </div>
                    <div className="col-span-3">
                      <label className="text-[9.5px] font-semibold text-slate-400">Channel</label>
                      <select
                        value={step.channel}
                        onChange={(e) =>
                          setCustomSteps((prev) =>
                            prev.map((s, i) =>
                              i === idx
                                ? { ...s, channel: e.target.value as AcquisitionSequenceStep['channel'] }
                                : s,
                            ),
                          )
                        }
                        className="w-full rounded border border-input bg-background px-1.5 py-1 text-xs"
                      >
                        <option value="Call">Call</option>
                        <option value="WhatsApp">WhatsApp</option>
                        <option value="Sample Kit">Sample Kit</option>
                        <option value="Proforma">Proforma</option>
                      </select>
                    </div>
                    <div className="col-span-6">
                      <label className="text-[9.5px] font-semibold text-slate-400">Step Action Title</label>
                      <input
                        type="text"
                        required
                        value={step.title}
                        placeholder="e.g. Send Rate & MRP sheet"
                        onChange={(e) =>
                          setCustomSteps((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s)),
                          )
                        }
                        className="w-full rounded border border-input bg-background px-2 py-1 text-xs"
                      />
                    </div>
                    <div className="col-span-1 flex justify-end pt-3">
                      <button
                        type="button"
                        disabled={customSteps.length <= 1}
                        onClick={() =>
                          setCustomSteps((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer disabled:opacity-30"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] px-4 py-2 font-semibold text-white cursor-pointer"
                >
                  {isCreating ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
                  Create Cadence
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Multi-Select Enroll Modal */}
      {enrollOpen && activeSequence && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setEnrollOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60">
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  Bulk Enroll Prospects → {activeSequence.name}
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Filter by source or stage and enroll multiple leads in one click
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnrollOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="p-4 border-b border-border flex flex-wrap items-center gap-2 text-xs">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
                <input
                  type="text"
                  value={enrollSearch}
                  onChange={(e) => setEnrollSearch(e.target.value)}
                  placeholder="Search firm, phone, district..."
                  className="w-full rounded-lg border border-input bg-background pl-8 pr-2.5 py-1.5 text-xs"
                />
              </div>
              <select
                value={enrollSourceFilter}
                onChange={(e) => setEnrollSourceFilter(e.target.value)}
                className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-semibold"
              >
                {enrollSourceOptions.map((s) => (
                  <option key={s} value={s}>
                    {s === 'All' ? 'All Sources' : s}
                  </option>
                ))}
              </select>
              <select
                value={enrollStageFilter}
                onChange={(e) => setEnrollStageFilter(e.target.value)}
                className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="All">All Stages</option>
                <option value="New">New</option>
                <option value="Qualified">Qualified</option>
                <option value="Price List / Sample Kit Sent">Price List / Sample Kit Sent</option>
                <option value="Pitching & Negotiation">Pitching &amp; Negotiation</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  const allIds = enrollCandidates.map((l) => l.id);
                  const allSelected =
                    allIds.length > 0 && allIds.every((id) => selectedLeadIds.has(id));
                  setSelectedLeadIds(allSelected ? new Set() : new Set(allIds));
                }}
                className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-semibold hover:bg-muted cursor-pointer"
              >
                Select All ({enrollCandidates.length})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-border">
              {enrollCandidates.length === 0 ? (
                <div className="p-10 text-center text-xs text-muted-foreground">
                  No matching unenrolled active leads found.
                </div>
              ) : (
                enrollCandidates.map((l) => {
                  const checked = selectedLeadIds.has(l.id);
                  return (
                    <label
                      key={l.id}
                      className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-blue-50/40 dark:hover:bg-slate-800/40 text-xs ${
                        checked ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedLeadIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(l.id)) next.delete(l.id);
                            else next.add(l.id);
                            return next;
                          })
                        }
                        className="size-4 rounded accent-[#0F6B54]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-foreground truncate">{l.firmName}</p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {l.phoneNormalized} · {l.district && l.state ? `${l.district}, ${l.state}` : 'Location Pending'} · {l.source}
                        </p>
                      </div>
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                        {l.stage}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3 bg-slate-50 dark:bg-slate-800/60">
              <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                {selectedLeadIds.size} selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEnrollOpen(false)}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedLeadIds.size === 0 || isEnrolling}
                  onClick={() => void handleBulkEnroll()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] disabled:opacity-50 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  {isEnrolling ? <Spinner className="size-3.5" /> : <Users className="size-3.5" />}
                  Enroll {selectedLeadIds.size} Prospect{selectedLeadIds.size === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SmartSequencesPage;
