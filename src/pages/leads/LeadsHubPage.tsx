import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Clock,
  FileSpreadsheet,
  Layers,
  LayoutGrid,
  MessageSquare,
  Phone,
  PhoneCall,
  Plus,
  Archive,
  ArrowRightLeft,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Table2,
  Webhook,
} from 'lucide-react';
import { indianStates } from '../../data/indianStatesAndDistricts';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useUserPermissions } from '../../hooks/useUserPermissions';
import { useTeamMembers } from '../../hooks/useTeamMembers';
import { useToast } from '../../contexts/ToastContext';
import {
  formatLeadStageLabel,
  getSlaStatus,
  LEAD_LICENSE_READINESS,
  LEAD_LOST_REASONS,
  LEAD_STAGES,
} from '../../lib/leadsEngine';
import { canActorTransferAnyTeamLead } from '../../lib/leadTransferEngine';
import { TransferLeadsModal } from '../../components/leads/TransferLeadsModal';
import { ReactivateDeadLeadModal } from '../../components/leads/ReactivateDeadLeadModal';
import { formatINR } from '../../lib/currencyFormat';
import { buildWhatsAppUrl } from '../../utils';
import type {
  DeadReasonCategory,
  DeadReasonCode,
  DistrictAvailabilityStatus,
  Lead,
  LeadLostReason,
  LeadStage,
} from '../../types';
import { TerritoryStatusPill } from '../../components/leads/TerritoryStatusPill';
import { AddLeadDrawer } from '../../components/leads/AddLeadDrawer';
import { ControlledDeadReasonPicker } from '../../components/leads/DeadReasonPicker';
import { getDeadReasonMeta } from '../../lib/superAdminIntelligenceEngine';
import { BulkCsvLeadsModal } from '../../components/leads/BulkCsvLeadsModal';
import { WebhookSetupModal } from '../../components/leads/WebhookSetupModal';
import { LeadDossierDrawer } from '../../components/leads/LeadDossierDrawer';
import { ConvertLeadWizardModal } from '../../components/leads/ConvertLeadWizardModal';
import { LeadFocusDialer } from '../../components/leads/LeadFocusDialer';

type HubViewMode = 'kanban' | 'table' | 'dialer' | 'dead_vault';

const STAGE_BADGE_STYLES: Record<LeadStage, string> = {
  New: 'border-sky-300/70 bg-sky-50/75 text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-200',
  Qualified: 'border-indigo-300/70 bg-indigo-50/75 text-indigo-800 dark:border-indigo-800/60 dark:bg-indigo-950/35 dark:text-indigo-200',
  'Price List / Sample Kit Sent': 'border-cyan-300/70 bg-cyan-50/75 text-cyan-800 dark:border-cyan-800/60 dark:bg-cyan-950/35 dark:text-cyan-200',
  'Pitching & Negotiation': 'border-violet-300/70 bg-violet-50/75 text-violet-800 dark:border-violet-800/60 dark:bg-violet-950/35 dark:text-violet-200',
  'Monopoly Reserved': 'border-amber-300/70 bg-amber-50/75 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-200',
  Converted: 'border-emerald-300/70 bg-emerald-50/75 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200',
  Lost: 'border-rose-300/60 bg-rose-50/65 text-rose-800 dark:border-rose-800/50 dark:bg-rose-950/30 dark:text-rose-200',
};

export const LeadsHubPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    leads,
    leadActivities,
    sequences,
    availableSources,
    getDistrictAvailability,
    updateLeadStage,
    reassignLeads,
    enrollLeadsInSequence,
    reserveLeadMonopoly,
  } = useLeads();
  const { isDemoMode } = useApp();
  const { user, userDisplayName, enterpriseRole } = useAuth();
  const { isSuperAdmin, hasAuthority } = useUserPermissions();
  const { memberNames } = useTeamMembers({ workspace: 'leads_acquisition', isDemoMode });
  const { addToast } = useToast();

  const canTransferLeads = useMemo(
    () =>
      canActorTransferAnyTeamLead({
        email: user?.email,
        displayName: userDisplayName,
        isSuperAdmin,
        enterpriseRole,
        canReassignOwn: hasAuthority('can_reassign_leads'),
        canTransferTeam: hasAuthority('can_transfer_team_leads'),
      }),
    [user?.email, userDisplayName, isSuperAdmin, enterpriseRole, hasAuthority],
  );

  const execChoices = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...memberNames,
            ...leads.map((l) => l.assignedTo),
            'Unassigned',
          ].filter(Boolean) as string[],
        ),
      ),
    [memberNames, leads],
  );

  const callsCountByLeadId = useMemo(() => {
    const map = new Map<string, number>();
    for (const act of leadActivities) {
      if (act.activityType === 'Call' || act.notes) {
        map.set(act.leadId, (map.get(act.leadId) || 0) + 1);
      }
    }
    return map;
  }, [leadActivities]);

  const [viewMode, setViewMode] = useState<HubViewMode>('kanban');
  const [searchTerm, setSearchTerm] = useState('');
  const [execFilter, setExecFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [stateFilter, setStateFilter] = useState('All');
  const [availFilter, setAvailFilter] = useState<'All' | DistrictAvailabilityStatus>('All');
  const [licenseFilter, setLicenseFilter] = useState('All');
  const [slaDueOnly, setSlaDueOnly] = useState(false);
  const [needsDetailsOnly, setNeedsDetailsOnly] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkExec, setBulkExec] = useState<string>('');
  const [bulkStage, setBulkStage] = useState<LeadStage>('Qualified');
  const [bulkSeqId, setBulkSeqId] = useState<string>('');
  const [transferModalLeads, setTransferModalLeads] = useState<Lead[]>([]);
  const [reactivateTargetLead, setReactivateTargetLead] = useState<Lead | null>(null);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isCsvOpen, setIsCsvOpen] = useState(false);
  const [isWebhookOpen, setIsWebhookOpen] = useState(false);
  const [activeDossierLeadId, setActiveDossierLeadId] = useState<string | null>(null);
  const [convertTargetLead, setConvertTargetLead] = useState<Lead | null>(null);
  const [lostPromptLead, setLostPromptLead] = useState<Lead | null>(null);
  const [lostReasonChoice, setLostReasonChoice] = useState<LeadLostReason>('District Locked');
  const [selectedDeadCode, setSelectedDeadCode] = useState<DeadReasonCode>('district_already_booked');
  const [selectedDeadCategory, setSelectedDeadCategory] = useState<DeadReasonCategory>('eligibility');
  const [selectedDeadNote, setSelectedDeadNote] = useState('');
  const [draggingLeadId, setDraggingLeadId] = useState<string | null>(null);

  const deadVaultCount = useMemo(
    () => leads.filter((l) => l.stage === 'Lost').length,
    [leads],
  );

  const filteredLeads = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return leads.filter((l) => {
      if (viewMode === 'dead_vault') {
        if (l.stage !== 'Lost') return false;
      } else {
        // Strict isolation: Dead / Lost leads NEVER mix into active Kanban, Action Table, or Dialer queues
        if (l.stage === 'Lost') return false;
      }
      if (execFilter !== 'All' && l.assignedTo !== execFilter) return false;
      if (sourceFilter !== 'All' && l.source !== sourceFilter) return false;
      if (stateFilter !== 'All' && l.state !== stateFilter) return false;
      if (licenseFilter !== 'All' && l.licenseReadiness !== licenseFilter) return false;
      if (availFilter !== 'All') {
        const av = getDistrictAvailability(l.state, l.district);
        if (av?.availabilityStatus !== availFilter) return false;
      }
      if (slaDueOnly) {
        const sla = getSlaStatus(l);
        if (!sla.isDueToday && !sla.isSlaBreached && l.stage !== 'New') return false;
      }
      if (needsDetailsOnly) {
        const missingLoc = l.locationConfirmed === false || !l.state || !l.district;
        const missingFirm = l.firmNameConfirmed === false;
        if (!missingLoc && !missingFirm) return false;
      }
      if (q) {
        const hay = `${l.firmName} ${l.contactPerson} ${l.phoneNormalized} ${l.district || ''} ${l.state || ''} ${l.rawLocationHint || ''} ${l.leadCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    leads,
    searchTerm,
    execFilter,
    sourceFilter,
    stateFilter,
    licenseFilter,
    availFilter,
    slaDueOnly,
    needsDetailsOnly,
    viewMode,
    getDistrictAvailability,
  ]);

  const handleStageDrop = async (targetStage: LeadStage) => {
    if (!draggingLeadId) return;
    const lead = leads.find((l) => l.id === draggingLeadId);
    setDraggingLeadId(null);
    if (!lead || lead.stage === targetStage) return;
    if (lead.stage === 'Converted') {
      addToast('Converted leads are read-only.', 'info');
      return;
    }

    if (targetStage === 'Converted') {
      setConvertTargetLead(lead);
      return;
    }
    if (targetStage === 'Lost') {
      setLostPromptLead(lead);
      return;
    }
    if (targetStage === 'Monopoly Reserved') {
      await updateLeadStage(lead.id, 'Monopoly Reserved');
      addToast(`Moved ${lead.firmName} to Closing / Docs Pending.`, 'success');
      return;
    }

    try {
      await updateLeadStage(lead.id, targetStage);
      addToast(`Moved ${lead.firmName} to ${targetStage}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update stage', 'error');
    }
  };

  const toggleRowSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkReassign = async () => {
    if (selectedIds.size === 0) return;
    await reassignLeads(Array.from(selectedIds), bulkExec);
    addToast(`Reassigned ${selectedIds.size} lead(s) to ${bulkExec}`, 'success');
    setSelectedIds(new Set());
  };

  const handleBulkStage = async () => {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    for (const id of ids) {
      await updateLeadStage(id, bulkStage).catch(() => {});
    }
    addToast(`Updated stage to ${bulkStage} for ${ids.length} lead(s)`, 'success');
    setSelectedIds(new Set());
  };

  const handleBulkEnrollSequence = async () => {
    const seqTarget = bulkSeqId || sequences[0]?.id;
    if (selectedIds.size === 0 || !seqTarget) return;
    const selectedLeadsList = leads.filter((l) => selectedIds.has(l.id));
    const eligibleIds = selectedLeadsList
      .filter((l) => !l.doNotDisturb && l.whatsappOptIn)
      .map((l) => l.id);
    const skippedCount = selectedLeadsList.length - eligibleIds.length;
    if (eligibleIds.length === 0) {
      addToast(
        `Skipped all ${skippedCount} selected contact(s): Do Not Disturb / WhatsApp opt-out under DPDP policy.`,
        'info',
      );
      return;
    }
    await enrollLeadsInSequence(eligibleIds, seqTarget);
    addToast(
      skippedCount > 0
        ? `Enrolled ${eligibleIds.length} lead(s) into sequence (${skippedCount} opted-out / DND skipped).`
        : `Enrolled ${eligibleIds.length} lead(s) into sequence`,
      skippedCount > 0 ? 'info' : 'success',
    );
    setSelectedIds(new Set());
  };

  return (
    <div className="space-y-5">
      {/* Header & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Leads &amp; Follow-Up Hub</h1>
          <p className="text-sm text-muted-foreground mt-1">
            7-stage acquisition pipeline, Speed-to-Lead focus dialer, post-onboarding territory locks &amp; atomic onboarding
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/leads/call-mode')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-info-soft px-3 py-2 text-xs font-semibold text-primary hover:opacity-90 cursor-pointer"
          >
            <PhoneCall className="size-3.5" />
            Call Mode
          </button>
          <button
            type="button"
            onClick={() => setIsWebhookOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <Webhook className="size-3.5 text-primary" />
            Meta / Portal Webhook
          </button>
          <button
            type="button"
            onClick={() => setIsCsvOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <FileSpreadsheet className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            Bulk Import (CSV / Excel)
          </button>
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="size-4" />
            Add Lead
          </button>
        </div>
      </div>

      {/* Filters & 3-View Switcher */}
      <div className="card-base p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[230px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search Firm, Contact, Phone, District..."
              className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm text-foreground"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSlaDueOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                slaDueOnly
                  ? 'border-rose-400 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              <Clock className="size-3.5" />
              SLA Due / Follow-Up Today
            </button>

            <button
              type="button"
              onClick={() => setNeedsDetailsOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                needsDetailsOnly
                  ? 'border-amber-400 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              Needs Details / Location Pending
            </button>

            <div className="flex rounded-lg border border-border bg-muted/60 p-1">
              {[
                { id: 'kanban', label: 'Pipeline Board', icon: LayoutGrid },
                { id: 'table', label: 'Action Table', icon: Table2 },
                { id: 'dialer', label: 'Focus Dialer', icon: Phone },
                { id: 'dead_vault', label: `Dead Vault (${deadVaultCount})`, icon: Archive },
              ].map((v) => {
                const Icon = v.icon;
                const active = viewMode === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setSelectedIds(new Set());
                      setViewMode(v.id as HubViewMode);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="size-3.5" />
                    {v.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <select
            value={execFilter}
            onChange={(e) => setExecFilter(e.target.value)}
            className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
          >
            <option value="All">All Executives</option>
            {execChoices.map((ex) => (
              <option key={ex} value={ex}>
                {ex}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
          >
            <option value="All">All Sources</option>
            {availableSources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
          >
            <option value="All">All States (36)</option>
            {indianStates.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={availFilter}
            onChange={(e) => setAvailFilter(e.target.value as 'All' | DistrictAvailabilityStatus)}
            className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
          >
            <option value="All">All Territory Status</option>
            <option value="Vacant - Monopoly Available">Vacant · Monopoly Available</option>
            <option value="Non-Monopoly Open">Non-Monopoly Open</option>
            <option value="Locked">Locked by Active Partner</option>
          </select>

          <select
            value={licenseFilter}
            onChange={(e) => setLicenseFilter(e.target.value)}
            className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
          >
            <option value="All">All License Readiness</option>
            {LEAD_LICENSE_READINESS.map((lr) => (
              <option key={lr} value={lr}>
                {lr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* View 1: Active Pipeline Board (Kanban — Dead / Lost strictly isolated in Dead Vault) */}
      {viewMode === 'kanban' && (
        <div className="flex gap-3.5 overflow-x-auto pb-3 custom-scrollbar">
          {LEAD_STAGES.filter((s) => s !== 'Lost').map((stage) => {
            const colLeads = filteredLeads.filter((l) => l.stage === stage);
            const colVal = colLeads.reduce((s, l) => s + (l.expectedFirstOrderValue || 0), 0);
            return (
              <div
                key={stage}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => void handleStageDrop(stage)}
                className="w-[300px] shrink-0 rounded-xl border border-border bg-muted/30 flex flex-col max-h-[70vh]"
              >
                <div className="border-b border-border px-3.5 py-3 flex items-center justify-between gap-2 bg-card/80 rounded-t-xl">
                  <div className="min-w-0">
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-bold truncate max-w-[205px] ${STAGE_BADGE_STYLES[stage]}`}
                    >
                      {formatLeadStageLabel(stage)}
                    </span>
                    <p className="mt-1 text-[11px] text-muted-foreground font-mono tabular-nums">
                      {formatINR(colVal)}
                    </p>
                  </div>
                  <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-bold text-foreground tabular-nums">
                    {colLeads.length}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 custom-scrollbar">
                  {colLeads.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-4 text-center text-[11px] text-muted-foreground">
                      Drop lead here
                    </div>
                  ) : (
                    colLeads.map((lead) => {
                      const avail = getDistrictAvailability(lead.state, lead.district);
                      const sla = getSlaStatus(lead);
                      return (
                        <div
                          key={lead.id}
                          draggable={lead.stage !== 'Converted'}
                          onDragStart={() => setDraggingLeadId(lead.id)}
                          onClick={() => setActiveDossierLeadId(lead.id)}
                          className="card-base p-3.5 space-y-2.5 cursor-pointer hover:shadow-md"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-[11px] font-mono text-muted-foreground">{lead.leadCode}</p>
                                <span
                                  className={`rounded-full px-1.5 py-0.2 text-[9px] font-bold tabular-nums ${
                                    lead.readinessScore >= 80
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : lead.readinessScore >= 60
                                      ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                  }`}
                                >
                                  Score {lead.readinessScore}
                                </span>
                              </div>
                              <h3 className="text-sm font-bold text-foreground leading-snug truncate">
                                {lead.firmName}
                              </h3>
                              <p className="text-xs text-muted-foreground truncate">
                                {lead.contactPerson} ·{' '}
                                {lead.district && lead.state
                                  ? `${lead.district}, ${lead.state}`
                                  : lead.rawLocationHint
                                  ? `Hint: ${lead.rawLocationHint}`
                                  : 'Location Pending'}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {(lead.locationConfirmed === false || !lead.state || !lead.district) && (
                              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                Location Pending
                              </span>
                            )}
                            {lead.firmNameConfirmed === false && (
                              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                Firm Pending
                              </span>
                            )}
                            {avail && <TerritoryStatusPill availability={avail} compact />}
                            <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-foreground">
                              {lead.licenseReadiness === 'Verified 20B/21B + GST'
                                ? '20B/21B Verified'
                                : lead.licenseReadiness === 'Applied / Under Process'
                                ? 'DL Applied'
                                : '3rd-Party Billing'}
                            </span>
                            {lead.demandedMolecules[0] && (
                              <span className="rounded-full border border-primary/30 bg-info-soft px-2 py-0.5 text-[10px] font-semibold text-primary truncate max-w-[180px]">
                                {lead.demandedMolecules[0]}
                              </span>
                            )}
                            {lead.sequenceStep > 0 && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                                <Layers className="size-2.5" /> Step {lead.sequenceStep}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={`font-semibold ${
                                sla.tone === 'rose'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : sla.tone === 'amber'
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-muted-foreground'
                              }`}
                            >
                              {sla.label}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                Math.max(lead.callAttempts || 0, callsCountByLeadId.get(lead.id) || 0) === 0
                                  ? 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  : 'border-indigo-300/70 bg-indigo-50 text-indigo-700 dark:border-indigo-700/60 dark:bg-indigo-950/40 dark:text-indigo-200'
                              }`}
                            >
                              {Math.max(lead.callAttempts || 0, callsCountByLeadId.get(lead.id) || 0)}{' '}
                              {Math.max(lead.callAttempts || 0, callsCountByLeadId.get(lead.id) || 0) === 1
                                ? 'call'
                                : 'calls'}
                            </span>
                            <span className="font-mono font-bold text-foreground">
                              {formatINR(lead.expectedFirstOrderValue)}
                            </span>
                          </div>

                          <div
                            className="flex items-center justify-between border-t border-border pt-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                              <span className="flex size-5 items-center justify-center rounded-full bg-info-soft text-[10px] font-bold text-primary">
                                {lead.assignedTo.charAt(0)}
                              </span>
                              {lead.assignedTo}
                            </span>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => navigate(`/leads/call-mode?leadId=${lead.id}`)}
                                title="Open in Acquisition Call Mode"
                                className="rounded p-1.5 text-primary hover:bg-info-soft cursor-pointer"
                              >
                                <Phone className="size-3.5" />
                              </button>
                              {lead.doNotDisturb || !lead.whatsappOptIn ? (
                                <span
                                  title="WhatsApp blocked: Opted Out / DND"
                                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-[10px] font-semibold bg-rose-50/75 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300"
                                >
                                  <ShieldAlert className="size-3" /> DND
                                </span>
                              ) : (
                                <a
                                  href={buildWhatsAppUrl(lead.whatsappNumber || lead.phoneNormalized) || '#'}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Open WhatsApp"
                                  className="rounded p-1.5 text-muted-foreground hover:bg-emerald-500/15 hover:text-emerald-600"
                                >
                                  <MessageSquare className="size-3.5" />
                                </a>
                              )}
                              {lead.stage !== 'Converted' && (
                                <button
                                  type="button"
                                  onClick={() => setConvertTargetLead(lead)}
                                  title="Convert to Franchise Partner"
                                  className="rounded p-1.5 text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-400 cursor-pointer"
                                >
                                  <ShieldCheck className="size-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* View 2: Master Action Table */}
      {viewMode === 'table' && (
        <div className="card-base overflow-hidden">
          {selectedIds.size > 0 && (
            <div className="border-b border-border bg-info-soft/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-foreground">{selectedIds.size} lead(s) selected</span>
              <div className="flex flex-wrap items-center gap-2">
                {sequences.length > 0 && (
                  <div className="flex items-center gap-1">
                    <select
                      value={bulkSeqId || sequences[0]?.id || ''}
                      onChange={(e) => setBulkSeqId(e.target.value)}
                      className="rounded border border-input bg-background px-2 py-1 text-xs"
                    >
                      {sequences.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleBulkEnrollSequence}
                      className="rounded bg-purple-600 px-2.5 py-1 font-semibold text-white hover:bg-purple-700 cursor-pointer"
                    >
                      Enroll Sequence
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1">
                  <select
                    value={bulkStage}
                    onChange={(e) => setBulkStage(e.target.value as LeadStage)}
                    className="rounded border border-input bg-background px-2 py-1 text-xs"
                  >
                    {LEAD_STAGES.filter((s) => s !== 'Converted' && s !== 'Lost').map((st) => (
                      <option key={st} value={st}>
                        {formatLeadStageLabel(st)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleBulkStage}
                    className="rounded border border-border bg-card px-2.5 py-1 font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    Change Stage
                  </button>
                </div>

                {canTransferLeads && (
                  <button
                    type="button"
                    onClick={() =>
                      setTransferModalLeads(leads.filter((l) => selectedIds.has(l.id)))
                    }
                    className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                  >
                    <ArrowRightLeft className="size-3.5" />
                    Transfer Selected ({selectedIds.size})
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={filteredLeads.length > 0 && selectedIds.size === filteredLeads.length}
                      onChange={(e) =>
                        setSelectedIds(
                          e.target.checked ? new Set(filteredLeads.map((l) => l.id)) : new Set(),
                        )
                      }
                    />
                  </th>
                  <th className="px-3 py-3">Firm &amp; Lead Code</th>
                  <th className="px-3 py-3">Demand &amp; Readiness</th>
                  <th className="px-3 py-3">District &amp; Availability</th>
                  <th className="px-3 py-3">Stage &amp; Sequence</th>
                  <th className="px-3 py-3">SLA / Dials</th>
                  <th className="px-3 py-3">Executive</th>
                  <th className="px-3 py-3 text-right">Est. Order</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredLeads.map((lead) => {
                  const avail = getDistrictAvailability(lead.state, lead.district);
                  const sla = getSlaStatus(lead);
                  return (
                    <tr
                      key={lead.id}
                      onClick={() => setActiveDossierLeadId(lead.id)}
                      className="hover:bg-muted/30 cursor-pointer"
                    >
                      <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(lead.id)}
                          onChange={() => toggleRowSelect(lead.id)}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <p className="font-bold text-foreground">{lead.firmName}</p>
                          {(lead.doNotDisturb || !lead.whatsappOptIn) && (
                            <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 px-1.5 py-0.2 text-[9px] font-bold text-rose-700 dark:text-rose-300">
                              <ShieldAlert className="size-2.5" /> DND
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          <span className="font-mono">{lead.leadCode}</span> · {lead.contactPerson} ·{' '}
                          <span className="font-mono">{lead.phoneNormalized}</span>
                        </p>
                      </td>
                      <td className="px-3 py-3 space-y-1">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                            lead.readinessScore >= 80
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : lead.readinessScore >= 60
                              ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          Score {lead.readinessScore}/100
                        </span>
                        {lead.demandedMolecules[0] && (
                          <p className="text-[10px] font-medium text-primary truncate max-w-[175px]">
                            {lead.demandedMolecules[0]}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 space-y-1">
                        {lead.district && lead.state ? (
                          <p className="font-medium text-foreground">
                            {lead.district}, {lead.state}
                          </p>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                              Location Pending
                            </span>
                            {lead.rawLocationHint && (
                              <p className="text-[10px] text-amber-700 dark:text-amber-300">
                                Hint: {lead.rawLocationHint}
                              </p>
                            )}
                          </div>
                        )}
                        {lead.firmNameConfirmed === false && (
                          <span className="inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            Firm Pending
                          </span>
                        )}
                        {avail && <TerritoryStatusPill availability={avail} compact />}
                      </td>
                      <td className="px-3 py-3 space-y-1">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${STAGE_BADGE_STYLES[lead.stage]}`}
                        >
                          {formatLeadStageLabel(lead.stage)}
                        </span>
                        {lead.sequenceStep > 0 && (
                          <p className="text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                            Sequence Step {lead.sequenceStep}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`block font-semibold ${
                            sla.tone === 'rose'
                              ? 'text-rose-600 dark:text-rose-400'
                              : sla.tone === 'amber'
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-muted-foreground'
                          }`}
                        >
                          {sla.label}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-indigo-300/60 bg-indigo-50/75 dark:border-indigo-700/60 dark:bg-indigo-950/35 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-200 tabular-nums mt-0.5">
                          {Math.max(lead.callAttempts || 0, callsCountByLeadId.get(lead.id) || 0)} calls ·{' '}
                          {lead.callsConnected} connected
                        </span>
                      </td>
                      <td className="px-3 py-3 font-medium">{lead.assignedTo}</td>
                      <td className="px-3 py-3 text-right font-mono font-semibold">
                        {formatINR(lead.expectedFirstOrderValue)}
                      </td>
                      <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate(`/leads/call-mode?leadId=${lead.id}`)}
                            title="Dial in Acquisition Call Mode"
                            className="rounded border border-primary/35 bg-info-soft p-1 text-primary hover:opacity-90 cursor-pointer"
                          >
                            <Phone className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveDossierLeadId(lead.id)}
                            className="rounded border border-border px-2 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                          >
                            Dossier
                          </button>
                          {lead.stage !== 'Converted' && (
                            <button
                              type="button"
                              onClick={() => setConvertTargetLead(lead)}
                              className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              Convert
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View 3: Focus Dialer */}
      {viewMode === 'dialer' && (
        <LeadFocusDialer
          leads={filteredLeads}
          onOpenDossier={(id) => setActiveDossierLeadId(id)}
          onOpenConvert={(lead) => setConvertTargetLead(lead)}
        />
      )}

      {/* View 4: Strict Dead Leads Vault (No auto-entry into active Call Loops; explicit Reactivate required) */}
      {viewMode === 'dead_vault' && (
        <div className="card-base overflow-hidden">
          <div className="border-b border-rose-200 dark:border-rose-900/60 bg-rose-50/75 dark:bg-rose-950/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-rose-900 dark:text-rose-200">
              <Archive className="size-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>
                <strong>Dead Leads Vault ({filteredLeads.length}):</strong> Completely isolated from Acquisition Call Mode, Alarms &amp; Kanban. Only clicking <strong>Reactivate</strong> returns a prospect into active queues.
              </span>
            </div>
            {selectedIds.size > 0 && canTransferLeads && (
              <button
                type="button"
                onClick={() =>
                  setTransferModalLeads(leads.filter((l) => selectedIds.has(l.id)))
                }
                className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
              >
                <ArrowRightLeft className="size-3.5" />
                Transfer Dead Archive ({selectedIds.size})
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all dead leads"
                      checked={filteredLeads.length > 0 && selectedIds.size === filteredLeads.length}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedIds(new Set(filteredLeads.map((l) => l.id)));
                        else setSelectedIds(new Set());
                      }}
                    />
                  </th>
                  <th className="px-3 py-3">Prospect / Territory</th>
                  <th className="px-3 py-3">Source &amp; Re-Inquiry</th>
                  <th className="px-3 py-3">Dead Reason &amp; Note</th>
                  <th className="px-3 py-3">Owner &amp; Marked Date</th>
                  <th className="px-3 py-3 text-right">Vault Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                      No leads in the Dead Vault match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((lead) => {
                    const meta = getDeadReasonMeta(lead.deadReasonCode, lead.deadReasonCategory);
                    return (
                      <tr
                        key={lead.id}
                        onClick={() => setActiveDossierLeadId(lead.id)}
                        className="hover:bg-muted/35 cursor-pointer"
                      >
                        <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(lead.id)}
                            onChange={() => toggleRowSelect(lead.id)}
                          />
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-bold text-foreground">{lead.firmName}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {lead.contactPerson} · <span className="font-mono">{lead.phoneNormalized}</span> · {lead.district}, {lead.state}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <span className="rounded bg-muted px-2 py-0.5 font-semibold text-foreground">
                            {lead.source}
                          </span>
                          {lead.pendingReinquiryAlert && (
                            <span className="ml-1.5 inline-flex rounded-full bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                              Re-Inquiry Alert
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 max-w-[260px]">
                          <p className="font-semibold text-rose-700 dark:text-rose-300">{meta.label}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {lead.deadNote || lead.lostReason || '—'}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-semibold text-foreground">{lead.assignedTo}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {lead.markedDeadAt ? new Date(lead.markedDeadAt).toLocaleDateString('en-IN') : 'Legacy'}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setReactivateTargetLead(lead)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                            >
                              <RotateCcw className="size-3" />
                              Reactivate
                            </button>
                            {canTransferLeads && (
                              <button
                                type="button"
                                onClick={() => setTransferModalLeads([lead])}
                                className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                              >
                                <ArrowRightLeft className="size-3" />
                                Transfer
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setActiveDossierLeadId(lead.id)}
                              className="rounded border border-border px-2 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                            >
                              Dossier
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Lost Reason Prompt Modal */}
      {lostPromptLead && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setLostPromptLead(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-border bg-card p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-foreground">Mark Lead as Lost</h3>
            <p className="text-xs text-muted-foreground">
              Select the reason <strong>{lostPromptLead.firmName}</strong> did not convert:
            </p>
            <ControlledDeadReasonPicker
              selectedCode={selectedDeadCode}
              note={selectedDeadNote}
              onChangeCode={(code, category, legacyReason) => {
                setSelectedDeadCode(code);
                setSelectedDeadCategory(category);
                setLostReasonChoice(legacyReason);
              }}
              onChangeNote={setSelectedDeadNote}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLostPromptLead(null)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const meta = getDeadReasonMeta(selectedDeadCode, selectedDeadCategory);
                  await updateLeadStage(
                    lostPromptLead.id,
                    'Lost',
                    (lostReasonChoice || meta.legacyLostReason) as LeadLostReason,
                    {
                      deadReasonCategory: selectedDeadCategory,
                      deadReasonCode: selectedDeadCode,
                      deadNote: selectedDeadNote.trim() || null,
                    },
                  );
                  addToast(`Marked ${lostPromptLead.firmName} as Dead / Lost (${meta.label})`, 'info');
                  setLostPromptLead(null);
                  setSelectedDeadNote('');
                }}
                className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
              >
                Confirm Dead / Lost
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drawers & Modals */}
      <AddLeadDrawer
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onOpenExistingLead={(id) => setActiveDossierLeadId(id)}
      />
      <BulkCsvLeadsModal isOpen={isCsvOpen} onClose={() => setIsCsvOpen(false)} />
      <WebhookSetupModal isOpen={isWebhookOpen} onClose={() => setIsWebhookOpen(false)} />
      <LeadDossierDrawer
        leadId={activeDossierLeadId}
        onClose={() => setActiveDossierLeadId(null)}
        onOpenConvert={(lead) => setConvertTargetLead(lead)}
      />
      <ConvertLeadWizardModal
        lead={convertTargetLead}
        isOpen={Boolean(convertTargetLead)}
        onClose={() => setConvertTargetLead(null)}
      />
      <TransferLeadsModal
        isOpen={transferModalLeads.length > 0}
        leadsToTransfer={transferModalLeads}
        onClose={() => setTransferModalLeads([])}
        onTransferred={() => setSelectedIds(new Set())}
      />
      <ReactivateDeadLeadModal
        isOpen={Boolean(reactivateTargetLead)}
        lead={reactivateTargetLead}
        onClose={() => setReactivateTargetLead(null)}
      />
    </div>
  );
};

export default LeadsHubPage;
