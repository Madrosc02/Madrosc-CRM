import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Award,
  BadgePercent,
  Calculator,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderKanban,
  Gift,
  Info,
  Layers,
  Mic,
  MicOff,
  Newspaper,
  Package,
  Pause,
  Phone,
  PhoneCall,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Swords,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import {
  formatBusinessProfileLabel,
  formatDurationMmSs,
  formatLeadStageLabel,
  getLeadAgeInfo,
  getMonopolyHoldStatus,
  getSlaStatus,
  LEAD_LOST_REASONS,
  LEAD_STAGES,
  matchProductsToProspectDemand,
  UNIFIED_CALL_OUTCOMES,
} from '../../lib/leadsEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import { openProformaPrintWindow } from '../../lib/proformaPrint';
import { getEnterpriseSettings } from '../../lib/workspace';
import { LocalAreaPulseCard } from '../../components/call-mode/LocalAreaPulseCard';
import {
  getQueueCheckpointSnapshot,
  resolveResumeQueueIndex,
  useCallModeSession,
} from '../../hooks/useCallModeSession';
import {
  buildTouchedLeadIds,
  isStrictNewUncalledLead,
  isStrictScheduledLead,
  matchesNewLeadsWindow,
  type NewLeadsWindowId,
} from '../../lib/leadQueueRules';
import type {
  Lead,
  LeadActivityType,
  LeadDeliveryStatus,
  LeadKitType,
  LeadStage,
  PitchCatalogProduct,
  RateApprovalStatus,
} from '../../types';
import { TerritoryStatusPill } from '../../components/leads/TerritoryStatusPill';
import { AdminPiDeleteButton } from '../../components/leads/AdminPiDeleteControls';
import { QuickConfirmLeadBar } from '../../components/leads/QuickConfirmLeadBar';
import { LeadDossierDrawer } from '../../components/leads/LeadDossierDrawer';
import { ConvertLeadWizardModal } from '../../components/leads/ConvertLeadWizardModal';
import { EditLeadModal } from '../../components/leads/EditLeadModal';
import { SaltProductQuickSearch } from '../../components/leads/SaltProductQuickSearch';
import { MarginSimulatorModal } from '../../components/leads/MarginSimulatorModal';
import { RequestRateApprovalModal } from '../../components/leads/RequestRateApprovalModal';
import {
  CallModeBattlecardsPanel,
  QuickCollateralDrawer,
} from '../../components/leads/CallModeBattlecardsAndVaultDrawer';
import Spinner from '../../components/ui/Spinner';

type QueueFilterId =
  | 'new_uncalled'
  | 'scheduled'
  | 'priority_sla'
  | 'due_today'
  | 'monopoly_expiring'
  | 'sample_delivered'
  | 'all_my_leads';

type CallModeTabId = 'overview' | 'activity' | 'territory' | 'proformas';
type ProductSubTabId = 'company_top' | 'segment_top' | 'full_catalog';
type TimelineFilterId = 'all' | 'Calls' | 'Samples' | 'Proformas' | 'Approvals' | 'Monopoly Locks';

const KIT_TYPES: LeadKitType[] = [
  'Product Catalogue & Price List',
  'Visual Aid + Product Samples',
  'Complete PCD Starter Kit',
];

const COURIER_PARTNERS = ['Blue Dart', 'DTDC', 'Delhivery', 'Trackon', 'India Post Speed'] as const;

const APPROVAL_PILL_STYLE: Record<RateApprovalStatus, string> = {
  Pending: 'border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300',
  Approved: 'border-emerald-500/40 bg-emerald-50/80 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300',
  'Counter-Offered': 'border-sky-500/40 bg-sky-50/80 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300',
  Rejected: 'border-rose-500/40 bg-rose-50/80 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300',
};

function toLocalDatetimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function matchesTimelineFilter(type: LeadActivityType, filter: TimelineFilterId): boolean {
  if (filter === 'all') return true;
  if (filter === 'Calls') return type === 'Call' || type === 'WhatsApp Pitch' || type === 'Price List Shared';
  if (filter === 'Samples') return type === 'Sample Kit Dispatched';
  if (filter === 'Proformas') return type === 'Proforma Generated';
  if (filter === 'Approvals') return type === 'Rate Approval';
  if (filter === 'Monopoly Locks') return type === 'Monopoly Reserved';
  return true;
}

const VALID_QUEUE_FILTERS: QueueFilterId[] = [
  'new_uncalled',
  'scheduled',
  'priority_sla',
  'due_today',
  'monopoly_expiring',
  'sample_delivered',
  'all_my_leads',
];

const VALID_NEW_WINDOWS: NewLeadsWindowId[] = ['today', '48h', '7d', 'all'];

function getFirmInitials(name?: string | null): string {
  const parts = (name || 'LD').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const QUEUE_SHORT_LABELS: Record<QueueFilterId, string> = {
  new_uncalled: 'New leads only',
  scheduled: 'Scheduled only',
  priority_sla: 'Priority SLA',
  due_today: 'Due today',
  monopoly_expiring: 'Hold expiring',
  sample_delivered: 'Samples',
  all_my_leads: 'All leads',
};

export const AcquisitionCallModePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { userSettings } = useApp();
  const { userDisplayName, user, enterpriseRole, selectWorkspace } = useAuth();
  const {
    leads,
    leadActivities,
    sampleDispatches,
    pitchCatalogProducts,
    topDemandingProducts,
    companyPitchAssets,
    yearlyIncentiveSlabs,
    leadProformas,
    rateApprovals,
    proformaCartByLead,
    toggleProformaCartSku,
    getDistrictAvailability,
    addDemandedMolecule,
    removeDemandedMolecule,
    updateLeadDemandNotes,
    logLeadCall,
    reserveLeadMonopoly,
    releaseLeadMonopoly,
    dispatchSampleKit,
    toggleLeadDndOptOut,
    refreshLeads,
  } = useLeads();
  const { addToast } = useToast();

  const execName = userDisplayName || user?.email?.split('@')[0] || 'Executive';
  const isSuperAdmin = enterpriseRole === 'super_admin';
  const company = useMemo(
    () => ({
      ...getEnterpriseSettings().company,
      ...(userSettings?.enterpriseSettings?.company || {}),
    }),
    [userSettings],
  );

  // Queue & Tab State
  const requestedStartFresh = searchParams.get('start') === '1';
  const {
    session: callSession,
    remoteReady: sessionRemoteReady,
    isFromPreviousDay,
    calledTodayCount,
    recordPosition,
    markCalled,
    restartSession,
  } = useCallModeSession('leads_acquisition');

  const [queueFilter, setQueueFilter] = useState<QueueFilterId>('priority_sla');
  const [newWindow, setNewWindow] = useState<NewLeadsWindowId>(() => {
    const w = searchParams.get('window') as NewLeadsWindowId | null;
    return w && VALID_NEW_WINDOWS.includes(w) ? w : 'all';
  });
  const [cursor, setCursor] = useState(0);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [skipCalledToday, setSkipCalledToday] = useState(true);
  const [pinnedLeadId, setPinnedLeadId] = useState<string | null>(() => searchParams.get('leadId'));
  const lastSelfNavLeadIdRef = useRef<string | null>(null);
  const sessionHydratedRef = useRef(false);
  const filtersRestoredRef = useRef(false);
  const [resumeBanner, setResumeBanner] = useState<{ text: string; dismissed: boolean } | null>(null);
  const [activeTab, setActiveTab] = useState<CallModeTabId>('activity');
  const [pitchToolsOpen, setPitchToolsOpen] = useState(false);
  const pitchToolsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pitchToolsOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (pitchToolsRef.current && !pitchToolsRef.current.contains(e.target as Node)) {
        setPitchToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [pitchToolsOpen]);

  // Persistent Cross-Tab Call Stopwatch
  const [callDurationSecs, setCallDurationSecs] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(false);

  // Smart Scroll-Collapse Sticky Banner (with hysteresis + manual peek toggle)
  const [isBannerScrolled, setIsBannerScrolled] = useState(false);
  const [bannerForceExpanded, setBannerForceExpanded] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      setIsBannerScrolled((prev) => {
        if (!prev && y > 100) return true;
        if (prev && y < 30) {
          setBannerForceExpanded(false);
          return false;
        }
        return prev;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isBannerCompact = isBannerScrolled && !bannerForceExpanded;

  // Tab 1 (Overview & Pitch) State
  const [newMoleculeInput, setNewMoleculeInput] = useState('');
  const [editingDemandNotes, setEditingDemandNotes] = useState(false);
  const [demandNotesDraft, setDemandNotesDraft] = useState('');
  const [productSubTab, setProductSubTab] = useState<ProductSubTabId>('company_top');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [copiedPhone, setCopiedPhone] = useState(false);

  // Tab 2 (Activity & Call Log) State
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilterId>('all');
  const [selectedOutcomeIdx, setSelectedOutcomeIdx] = useState(0);
  const [overrideStageOpen, setOverrideStageOpen] = useState(false);
  const [manualStage, setManualStage] = useState<LeadStage | ''>('');
  const [lostReason, setLostReason] = useState<string>(LEAD_LOST_REASONS[0]);
  const [nextFollowup, setNextFollowup] = useState('');
  const [callNotes, setCallNotes] = useState('');
  const [isLoggingCall, setIsLoggingCall] = useState(false);
  const [isTogglingHold, setIsTogglingHold] = useState(false);
  const [isTogglingDnd, setIsTogglingDnd] = useState(false);

  // Voice-to-Text Dictation
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  // Modals / Drawers
  const [usesModalBrand, setUsesModalBrand] = useState<{ brand: string; uses: string[] } | null>(null);
  const [dossierLeadId, setDossierLeadId] = useState<string | null>(null);
  const [editLeadOpen, setEditLeadOpen] = useState(false);
  const [convertLead, setConvertLead] = useState<Lead | null>(null);
  const [sampleModalOpen, setSampleModalOpen] = useState(false);
  const [marginModalOpen, setMarginModalOpen] = useState(false);
  const [collateralDrawerOpen, setCollateralDrawerOpen] = useState(false);
  const [battlecardsDrawerOpen, setBattlecardsDrawerOpen] = useState(false);
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [kitType, setKitType] = useState<LeadKitType>('Visual Aid + Product Samples');
  const [courierPartner, setCourierPartner] = useState<string>('Blue Dart');
  const [awbNumber, setAwbNumber] = useState('');
  const [isDispatchingKit, setIsDispatchingKit] = useState(false);

  // Sync URL ?queue=..., ?window=..., and ?leadId=... strictly preserving queue isolation
  useEffect(() => {
    const paramQueue = searchParams.get('queue') as QueueFilterId | null;
    const paramWindow = searchParams.get('window') as NewLeadsWindowId | null;
    const paramId = searchParams.get('leadId');

    if (paramWindow && VALID_NEW_WINDOWS.includes(paramWindow)) {
      setNewWindow(paramWindow);
    }

    if (paramQueue && VALID_QUEUE_FILTERS.includes(paramQueue)) {
      setQueueFilter(paramQueue);
      if (paramId) {
        lastSelfNavLeadIdRef.current = paramId;
        setPinnedLeadId(paramId);
      } else {
        lastSelfNavLeadIdRef.current = null;
        setPinnedLeadId(null);
        setCursor(0);
      }
      return;
    }

    if (paramId && lastSelfNavLeadIdRef.current !== paramId) {
      lastSelfNavLeadIdRef.current = paramId;
      setPinnedLeadId(paramId);
      setQueueFilter('all_my_leads');
    }
  }, [searchParams]);

  // Restore saved queueFilter once when entering without an explicit leadId, queue, or start=1
  useEffect(() => {
    if (filtersRestoredRef.current) return;
    const paramId = searchParams.get('leadId');
    const paramQueue = searchParams.get('queue') as QueueFilterId | null;
    if (paramQueue && VALID_QUEUE_FILTERS.includes(paramQueue)) {
      filtersRestoredRef.current = true;
      setQueueFilter(paramQueue);
      if (!paramId) {
        setPinnedLeadId(null);
        setCursor(0);
      }
      return;
    }
    if (paramId || requestedStartFresh) {
      filtersRestoredRef.current = true;
      if (requestedStartFresh) {
        restartSession({ queueFilter: 'priority_sla' });
        setSearchParams({}, { replace: true });
      }
      return;
    }
    if (!sessionRemoteReady && !callSession) return;
    filtersRestoredRef.current = true;
    const savedFilter = callSession?.activeFilters?.queueFilter as QueueFilterId | undefined;
    if (savedFilter && VALID_QUEUE_FILTERS.includes(savedFilter)) {
      setQueueFilter(savedFilter);
    }
  }, [searchParams, requestedStartFresh, sessionRemoteReady, callSession, restartSession, setSearchParams]);

  // Persistent timer interval across all 4 tabs
  useEffect(() => {
    if (!isTimerRunning) return undefined;
    const id = window.setInterval(() => {
      setCallDurationSecs((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isTimerRunning]);

  const activeLeads = useMemo(
    () => leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost'),
    [leads],
  );

  const deliveredLeadIds = useMemo(
    () =>
      new Set(
        sampleDispatches
          .filter((d) => d.deliveryStatus === ('Delivered' as LeadDeliveryStatus))
          .map((d) => d.leadId),
      ),
    [sampleDispatches],
  );

  const myLeadsPool = useMemo(() => {
    if (isSuperAdmin || enterpriseRole === 'sales_manager') return activeLeads;
    const exactMine = activeLeads.filter(
      (l) => l.assignedTo.toLowerCase() === execName.toLowerCase(),
    );
    return exactMine.length > 0 ? exactMine : activeLeads;
  }, [activeLeads, isSuperAdmin, enterpriseRole, execName]);

  // Strict zero-action / zero-remark touched IDs across ALL 5 interaction tables
  const touchedLeadIds = useMemo(
    () =>
      buildTouchedLeadIds({
        leads: activeLeads,
        leadActivities,
        leadProformas,
        sampleDispatches,
        rateApprovals,
      }),
    [activeLeads, leadActivities, leadProformas, sampleDispatches, rateApprovals],
  );

  const queues = useMemo(() => {
    const nowMs = Date.now();
    const d = new Date(nowMs);
    const startOfTodayMs = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

    const new_uncalled = myLeadsPool
      .filter(
        (l) =>
          isStrictNewUncalledLead(l, touchedLeadIds) &&
          matchesNewLeadsWindow(l, newWindow, nowMs, startOfTodayMs),
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const scheduled = myLeadsPool
      .filter((l) => isStrictScheduledLead(l, touchedLeadIds))
      .sort((a, b) => {
        const ta = new Date(a.nextFollowupAt as string).getTime();
        const tb = new Date(b.nextFollowupAt as string).getTime();
        return ta - tb;
      });

    const priority_sla = activeLeads
      .filter((l) => {
        const sla = getSlaStatus(l);
        return l.stage === 'New' || sla.isSlaBreached;
      })
      .sort((a, b) => (b.readinessScore || 0) - (a.readinessScore || 0));

    const due_today = activeLeads.filter((l) => getSlaStatus(l).isDueToday);

    const monopoly_expiring = activeLeads.filter((l) => {
      const hold = getMonopolyHoldStatus(l);
      return hold.isActiveHold && (hold.hoursRemaining ?? 99) <= 24;
    });

    const sample_delivered = activeLeads.filter((l) => deliveredLeadIds.has(l.id));

    return {
      new_uncalled,
      scheduled,
      priority_sla,
      due_today,
      monopoly_expiring,
      sample_delivered,
      all_my_leads: myLeadsPool,
    };
  }, [activeLeads, touchedLeadIds, newWindow, deliveredLeadIds, myLeadsPool]);

  const activeQueue = queues[queueFilter];
  const safeIndex = useMemo(() => {
    if (pinnedLeadId) {
      const idx = activeQueue.findIndex((l) => l.id === pinnedLeadId);
      if (idx >= 0) return idx;
    }
    return activeQueue.length > 0 ? Math.min(cursor, activeQueue.length - 1) : 0;
  }, [activeQueue, cursor, pinnedLeadId]);

  const currentLead = activeQueue[safeIndex] || null;

  // Reset per-lead drafts when lead changes
  useEffect(() => {
    if (!currentLead) return;
    setDemandNotesDraft(currentLead.demandNotes || '');
    setEditingDemandNotes(false);
    setSelectedOutcomeIdx(0);
    setOverrideStageOpen(false);
    setManualStage('');
    setCallNotes('');
    setIsTimerRunning(false);
    setCallDurationSecs(0);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(11, 0, 0, 0);
    setNextFollowup(toLocalDatetimeInputValue(tomorrow));
  }, [currentLead?.id]);

  // Strict Per-Queue Smart Resume — NEVER leaks a checkpoint from a different queue!
  useEffect(() => {
    if (sessionHydratedRef.current) return;
    if (searchParams.get('leadId') || requestedStartFresh) {
      sessionHydratedRef.current = true;
      return;
    }
    if (activeQueue.length === 0) return;
    if (!sessionRemoteReady && !callSession) return;

    sessionHydratedRef.current = true;
    const queueSnap = getQueueCheckpointSnapshot(callSession, queueFilter);
    if (!queueSnap?.lastEntityId) {
      // Fresh entry into this isolated queue — start cleanly at #1
      setPinnedLeadId(null);
      setCursor(0);
      setResumeBanner(null);
      return;
    }

    const target = resolveResumeQueueIndex(activeQueue, queueSnap, skipCalledToday);
    if (!target.entity) return;

    lastSelfNavLeadIdRef.current = target.entity.id;
    setPinnedLeadId(target.entity.id);
    setCursor(target.index);

    const prefix = isFromPreviousDay ? 'Prev' : 'Resumed';
    setResumeBanner({
      text: `${prefix} #${target.index + 1}`,
      dismissed: false,
    });
  }, [
    activeQueue,
    queueFilter,
    searchParams,
    requestedStartFresh,
    sessionRemoteReady,
    callSession,
    skipCalledToday,
    isFromPreviousDay,
  ]);

  // Persist current lead checkpoint strictly under the active queueKey
  useEffect(() => {
    if (!currentLead || !sessionHydratedRef.current) return;
    recordPosition({
      entityId: currentLead.id,
      entityName: currentLead.firmName,
      index: safeIndex,
      queueKey: queueFilter,
      activeFilters: { queueFilter },
    });
  }, [currentLead?.id, safeIndex, queueFilter, recordPosition]);

  // Lead-scoped derived data
  const availability = useMemo(
    () => (currentLead ? getDistrictAvailability(currentLead.state, currentLead.district) : null),
    [currentLead, getDistrictAvailability],
  );

  const sla = currentLead ? getSlaStatus(currentLead) : null;
  const ageInfo = currentLead ? getLeadAgeInfo(currentLead.createdAt) : null;
  const selectedOutcome = UNIFIED_CALL_OUTCOMES[selectedOutcomeIdx] || UNIFIED_CALL_OUTCOMES[0];
  const effectiveNextStage: LeadStage | undefined = overrideStageOpen && manualStage
    ? manualStage
    : selectedOutcome.targetStage ?? undefined;

  const leadInteractionStats = useMemo(() => {
    if (!currentLead) {
      return { callsMade: 0, totalInteractions: 0, lastDateLabel: null as string | null };
    }
    const acts = leadActivities.filter((a) => a.leadId === currentLead.id);
    const proformasForLead = leadProformas.filter((p) => p.leadId === currentLead.id);
    const callsFromActs = acts.filter((a) => a.activityType === 'Call').length;
    const callsMade = Math.max(callsFromActs, currentLead.callAttempts || 0);
    const totalInteractions = acts.length + proformasForLead.length;
    const latestTs = acts
      .map((a) => new Date(a.createdAt).getTime())
      .filter((t) => !Number.isNaN(t))
      .sort((a, b) => b - a)[0];
    const lastDateLabel = latestTs
      ? new Date(latestTs).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
      : null;
    return { callsMade, totalInteractions, lastDateLabel };
  }, [currentLead, leadActivities, leadProformas]);

  const leadActivitiesFiltered = useMemo(() => {
    if (!currentLead) return [];
    return leadActivities
      .filter((a) => a.leadId === currentLead.id)
      .filter((a) => matchesTimelineFilter(a.activityType, timelineFilter))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [leadActivities, currentLead, timelineFilter]);

  const lastCallSummary = useMemo(() => {
    if (!currentLead) return null;
    const latest = leadActivities
      .filter((a) => a.leadId === currentLead.id && a.activityType === 'Call')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    if (!latest) return null;
    return latest.notes || latest.outcome || 'Call logged';
  }, [leadActivities, currentLead]);

  const lastCallTimestamp = useMemo(() => {
    if (!currentLead) return null;
    const latest = leadActivities
      .filter((a) => a.leadId === currentLead.id && a.activityType === 'Call')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    if (!latest) return null;
    return new Date(latest.createdAt).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  }, [leadActivities, currentLead]);

  const currentCart = currentLead ? proformaCartByLead[currentLead.id] || [] : [];
  const currentCartIds = useMemo(() => new Set(currentCart.map((p) => p.id)), [currentCart]);

  const activeOffers = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.isActive && a.assetType === 'FRANCHISE_OFFER')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [companyPitchAssets],
  );

  const activeIncentiveSlabs = useMemo(
    () =>
      yearlyIncentiveSlabs
        .filter((s) => s.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.minAnnualTurnover - b.minAnnualTurnover),
    [yearlyIncentiveSlabs],
  );

  const leadSavedProformas = useMemo(
    () =>
      currentLead
        ? leadProformas
            .filter((p) => p.leadId === currentLead.id)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        : [],
    [leadProformas, currentLead],
  );

  const leadApprovalHistory = useMemo(
    () =>
      currentLead
        ? rateApprovals
            .filter((r) => r.leadId === currentLead.id)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        : [],
    [rateApprovals, currentLead],
  );

  // Product matching & filtering across 3 Sub-Tabs
  const matchedCatalog = useMemo(() => {
    const base =
      productSubTab === 'company_top' && topDemandingProducts.length > 0
        ? topDemandingProducts
        : pitchCatalogProducts;
    return matchProductsToProspectDemand(currentLead, base);
  }, [currentLead, pitchCatalogProducts, topDemandingProducts, productSubTab]);

  const displayedProducts = useMemo(() => {
    let list = matchedCatalog;
    if (productSubTab === 'segment_top') {
      const segFiltered = matchedCatalog.filter((m) => m.matchScore > 0);
      list = segFiltered.length > 0 ? segFiltered : matchedCatalog.slice(0, 8);
    } else if (productSubTab === 'company_top') {
      list = [...matchedCatalog]
        .sort(
          (a, b) =>
            (a.product.demandRank ?? 999) - (b.product.demandRank ?? 999) ||
            b.matchScore - a.matchScore,
        )
        .slice(0, 10);
    }
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(({ product }) =>
      `${product.brandName} ${product.composition} ${product.segment}`.toLowerCase().includes(q),
    );
  }, [matchedCatalog, productSubTab, catalogSearch]);

  // Stepper Helpers (bounded — never silently wrap or switch queueFilter)
  const jumpToQueueIndex = (targetIdx: number) => {
    if (activeQueue.length === 0) return;
    const bounded = Math.min(Math.max(0, targetIdx), activeQueue.length - 1);
    const nextTarget = activeQueue[bounded];
    if (!nextTarget) return;
    lastSelfNavLeadIdRef.current = nextTarget.id;
    setPinnedLeadId(nextTarget.id);
    setCursor(bounded);
    setSearchParams({ leadId: nextTarget.id }, { replace: true });
  };

  const stepLead = (delta: number) => {
    if (activeQueue.length === 0) return;
    let nextIdx = safeIndex + delta;
    if (delta > 0 && skipCalledToday && callSession?.calledTodayIds.length) {
      const calledSet = new Set(callSession.calledTodayIds);
      while (nextIdx < activeQueue.length && calledSet.has(activeQueue[nextIdx].id)) {
        nextIdx += 1;
      }
      if (nextIdx >= activeQueue.length) {
        addToast('All remaining leads in this queue are already called today.', 'info');
        nextIdx = activeQueue.length - 1;
      }
    }
    if (nextIdx < 0 || nextIdx >= activeQueue.length) return;
    jumpToQueueIndex(nextIdx);
  };

  const handleQueueTabClick = (filterId: QueueFilterId) => {
    lastSelfNavLeadIdRef.current = null;
    setQueueFilter(filterId);
    setSearchParams({ queue: filterId }, { replace: true });
    const nextSnap = getQueueCheckpointSnapshot(callSession, filterId);
    if (nextSnap?.lastEntityId) {
      const nextList = queues[filterId];
      const target = resolveResumeQueueIndex(nextList, nextSnap, skipCalledToday);
      setPinnedLeadId(target.entity?.id || null);
      setCursor(target.index);
      setResumeBanner(
        target.reason !== 'start'
          ? { text: `Resumed #${target.index + 1}`, dismissed: false }
          : null,
      );
    } else {
      setPinnedLeadId(null);
      setCursor(0);
      setResumeBanner(null);
    }
  };

  const handleCopyPhone = () => {
    if (!currentLead) return;
    navigator.clipboard.writeText(currentLead.phoneNormalized);
    setCopiedPhone(true);
    addToast(`Copied ${currentLead.phoneNormalized}`, 'success');
    setTimeout(() => setCopiedPhone(false), 1800);
  };

  const handleCallNow = () => {
    if (!currentLead) return;
    if (isTimerRunning) {
      setIsTimerRunning(false);
      setActiveTab('activity');
      addToast('Call ended — log outcome & notes on the right.', 'info');
      return;
    }
    setIsTimerRunning(true);
    window.location.href = `tel:${currentLead.phoneNormalized}`;
  };

  const handleAddMolecule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentLead || !newMoleculeInput.trim()) return;
    await addDemandedMolecule(currentLead.id, newMoleculeInput.trim());
    addToast(`Added "${newMoleculeInput.trim()}" to prospect demand`, 'success');
    setNewMoleculeInput('');
  };

  const handleSaveDemandNotes = async () => {
    if (!currentLead) return;
    await updateLeadDemandNotes(currentLead.id, demandNotesDraft);
    setEditingDemandNotes(false);
    addToast('Demand notes saved.', 'success');
  };

  const handleToggleDndOptOut = async () => {
    if (!currentLead || isTogglingDnd) return;
    setIsTogglingDnd(true);
    try {
      const nextBlocked = !(currentLead.doNotDisturb || !currentLead.whatsappOptIn);
      await toggleLeadDndOptOut(
        currentLead.id,
        nextBlocked,
        nextBlocked ? 'Marked Opt-Out during Acquisition Call' : null,
      );
      addToast(
        nextBlocked
          ? `${currentLead.firmName} marked Opt-Out / DND.`
          : `${currentLead.firmName} DPDP WhatsApp consent restored.`,
        nextBlocked ? 'info' : 'success',
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to update consent.', 'error');
    } finally {
      setIsTogglingDnd(false);
    }
  };

  const handleToggleDictation = () => {
    if (!speechSupported) {
      addToast('Browser speech recognition is unavailable here. Use Chrome or Edge.', 'info');
      return;
    }
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    try {
      const SpeechRec =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const recognition = new SpeechRec();
      recognition.lang = 'en-IN';
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          if (event.results[i].isFinal) {
            transcript += event.results[i][0].transcript + ' ';
          }
        }
        const cleaned = transcript.trim();
        if (cleaned) {
          setCallNotes((prev) => (prev ? `${prev.trim()} ${cleaned}` : cleaned));
        }
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
      addToast('Listening... speak your call notes.', 'info');
    } catch {
      setIsListening(false);
    }
  };

  const applyFollowupPresetHours = (hoursFromNow: number | null, tomorrowElevenAm = false) => {
    const dt = new Date();
    if (tomorrowElevenAm) {
      dt.setDate(dt.getDate() + 1);
      dt.setHours(11, 0, 0, 0);
    } else if (hoursFromNow !== null) {
      dt.setHours(dt.getHours() + hoursFromNow);
    }
    setNextFollowup(toLocalDatetimeInputValue(dt));
  };

  const handleLogCall = async (advanceAfterSave: boolean) => {
    if (!currentLead || isLoggingCall) return;
    setIsLoggingCall(true);
    try {
      const lostSuffix =
        effectiveNextStage === 'Lost' && lostReason ? ` [Reason: ${lostReason}]` : '';
      const composedSummary = `${callNotes.trim() || selectedOutcome.outcome}${lostSuffix}`;
      const followIso =
        effectiveNextStage === 'Lost'
          ? undefined
          : nextFollowup
            ? new Date(nextFollowup).toISOString()
            : undefined;

      await logLeadCall({
        leadId: currentLead.id,
        outcome: selectedOutcome.outcome,
        notes: composedSummary,
        nextFollowupAt: followIso,
        nextStage: effectiveNextStage,
        durationSeconds: callDurationSecs,
        isConnected: selectedOutcome.isConnected,
      });

      setIsTimerRunning(false);
      setCallDurationSecs(0);
      markCalled({
        entityId: currentLead.id,
        entityName: currentLead.firmName,
        index: safeIndex,
        queueKey: queueFilter,
        activeFilters: { queueFilter },
      });
      addToast(
        `Logged "${selectedOutcome.outcome}" for ${currentLead.firmName}`,
        'success',
      );
      if (queueFilter === 'new_uncalled') {
        // Lead immediately graduates out of New Uncalled — land cleanly on the next untouched lead
        setPinnedLeadId(null);
        setCursor(Math.min(safeIndex, Math.max(0, activeQueue.length - 2)));
      } else if ((advanceAfterSave || autoAdvance) && safeIndex < activeQueue.length - 1) {
        stepLead(1);
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to log call.', 'error');
    } finally {
      setIsLoggingCall(false);
    }
  };

  const handleDispatchSample = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentLead || isDispatchingKit) return;
    setIsDispatchingKit(true);
    try {
      await dispatchSampleKit({
        leadId: currentLead.id,
        kitType,
        courierPartner,
        awbNumber: awbNumber.trim() || `AWB-${Math.floor(100000 + Math.random() * 899999)}`,
      });
      addToast(`Sample Kit logged for ${currentLead.firmName}`, 'success');
      setSampleModalOpen(false);
      setAwbNumber('');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Sample dispatch failed.', 'error');
    } finally {
      setIsDispatchingKit(false);
    }
  };

  const isDndBlocked = currentLead ? currentLead.doNotDisturb || !currentLead.whatsappOptIn : false;

  const queueTabs: { id: QueueFilterId; label: string; count: number }[] = [
    { id: 'new_uncalled', label: 'New uncalled', count: queues.new_uncalled.length },
    { id: 'scheduled', label: 'Scheduled', count: queues.scheduled.length },
    { id: 'priority_sla', label: 'Priority SLA', count: queues.priority_sla.length },
    { id: 'due_today', label: 'Due today', count: queues.due_today.length },
    { id: 'sample_delivered', label: 'Samples', count: queues.sample_delivered.length },
    { id: 'all_my_leads', label: 'All', count: queues.all_my_leads.length },
  ];

  const mainTabs: { id: CallModeTabId; label: string; badge?: number }[] = [
    { id: 'activity', label: 'Activity & call log', badge: leadActivitiesFiltered.length || undefined },
    { id: 'overview', label: 'Overview & pitch', badge: currentCart.length || undefined },
    { id: 'territory', label: 'Territory context' },
    {
      id: 'proformas',
      label: 'Proforma invoices & approvals',
      badge: leadSavedProformas.length + leadApprovalHistory.length || undefined,
    },
  ];

  const WINDOW_CHIPS: { id: NewLeadsWindowId; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: '48h', label: '48h' },
    { id: '7d', label: '7d' },
    { id: 'all', label: 'All untouched' },
  ];

  return (
    <div className="space-y-3 pb-16">
      {/* 1. CLEAN SINGLE-ROW QUEUE & NAVIGATION BAR (Duplicate Top Stopwatch Removed) */}
      <div className="flex min-h-[42px] flex-wrap xl:flex-nowrap items-center justify-between gap-2.5 rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        {/* Left: Restrained Queue Filter Tabs (xl+) or Dropdown (<xl) */}
        <div className="flex items-center gap-1 min-w-0">
          <div className="hidden xl:flex items-center gap-0.5">
            {queueTabs.map((tab) => {
              const active = queueFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleQueueTabClick(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0F6B54] text-white font-semibold shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[10px] font-semibold tabular-nums ${
                      active ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <select
            aria-label="Select Call Mode queue"
            value={queueFilter}
            onChange={(e) => handleQueueTabClick(e.target.value as QueueFilterId)}
            className="xl:hidden h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-[11.5px] font-semibold text-foreground cursor-pointer focus:border-[#0F6B54] focus:outline-none"
          >
            {queueTabs.map((tab) => (
              <option key={tab.id} value={tab.id}>
                {tab.label} ({tab.count})
              </option>
            ))}
          </select>
        </div>

        {/* Right: Active Lock Chip + Freshness Window + Skip/Reset + Pitch Tools + Stepper */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {(queueFilter === 'new_uncalled' || queueFilter === 'scheduled') && (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F6B54] dark:text-emerald-300 whitespace-nowrap">
              <Check className="size-3" />
              {QUEUE_SHORT_LABELS[queueFilter]}
            </span>
          )}

          {queueFilter === 'new_uncalled' && (
            <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[10px]">
              {WINDOW_CHIPS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    setNewWindow(w.id);
                    setPinnedLeadId(null);
                    setCursor(0);
                    setSearchParams({ queue: 'new_uncalled', window: w.id }, { replace: true });
                  }}
                  className={`rounded px-1.5 py-0.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    newWindow === w.id
                      ? 'bg-[#0E1715] text-white dark:bg-[#0F6B54]'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          )}

          {resumeBanner && !resumeBanner.dismissed && (
            <span
              title={`${resumeBanner.text} in ${QUEUE_SHORT_LABELS[queueFilter]}`}
              className="hidden sm:inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
            >
              <span className="size-1.5 rounded-full bg-[#10B981]" />
              {resumeBanner.text}
            </span>
          )}

          <label
            title="Skip leads already called today"
            className="hidden sm:inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-[10.5px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap"
          >
            <input
              type="checkbox"
              checked={skipCalledToday}
              onChange={(e) => setSkipCalledToday(e.target.checked)}
              className="size-3 rounded border-slate-300 text-[#0F6B54]"
            />
            Skip ({calledTodayCount})
          </label>

          <button
            type="button"
            title="Restart this queue from #1"
            onClick={() => {
              restartSession({ queueFilter }, queueFilter);
              setResumeBanner(null);
              setPinnedLeadId(null);
              setCursor(0);
            }}
            className="inline-flex size-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <RotateCcw className="size-3" />
          </button>

          <div ref={pitchToolsRef} className="relative">
            <button
              type="button"
              onClick={() => setPitchToolsOpen((v) => !v)}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                pitchToolsOpen || battlecardsDrawerOpen
                  ? 'border-[#0F6B54]/40 bg-emerald-50 dark:bg-emerald-950/40 text-[#0F6B54] dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="size-3" />
              <span>Pitch tools</span>
              <ChevronDown className={`size-3 transition-transform ${pitchToolsOpen ? 'rotate-180' : ''}`} />
            </button>

            {pitchToolsOpen && (
              <div className="absolute right-0 top-full z-[70] mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 shadow-xl text-xs">
                <button
                  type="button"
                  disabled={!currentLead}
                  onClick={() => {
                    setMarginModalOpen(true);
                    setPitchToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <Calculator className="size-3.5 text-[#0F6B54]" />
                  Margin &amp; ROI
                </button>
                <button
                  type="button"
                  disabled={!currentLead}
                  onClick={() => {
                    setCollateralDrawerOpen(true);
                    setPitchToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <FolderKanban className="size-3.5 text-[#0F6B54]" />
                  Collaterals
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBattlecardsDrawerOpen((v) => !v);
                    setPitchToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Swords className="size-3.5 text-amber-600" />
                  {battlecardsDrawerOpen ? 'Hide Objection Tips' : 'Objection Tips'}
                </button>
                {currentLead && (
                  <button
                    type="button"
                    onClick={() => {
                      setDossierLeadId(currentLead.id);
                      setPitchToolsOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Info className="size-3.5 text-[#0F6B54]" />
                    360° Dossier
                  </button>
                )}
              </div>
            )}
          </div>

          {activeQueue.length > 0 && (
            <div className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1 text-[11px]">
              <button
                type="button"
                disabled={safeIndex <= 0}
                onClick={() => stepLead(-1)}
                className="rounded p-0.5 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                title="Previous Lead"
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <span className="px-1.5 font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {safeIndex + 1} / {activeQueue.length}
              </span>
              <button
                type="button"
                disabled={safeIndex >= activeQueue.length - 1}
                onClick={() => stepLead(1)}
                className="rounded p-0.5 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                title="Next Lead"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Objection Battlecards Drawer (strictly outside Overview & Pitch) */}
      {battlecardsDrawerOpen && (
        <div className="relative">
          <CallModeBattlecardsPanel
            onAddProofToPitch={(snippet) => {
              setCallNotes((prev) => (prev ? `${prev}\n${snippet}` : snippet));
              addToast('Added counter-pitch proof to your call summary notes.', 'success');
            }}
          />
        </div>
      )}

      {!currentLead ? (
        <div className="card-base p-12 text-center space-y-3">
          <PhoneCall className="size-10 text-emerald-500 mx-auto" />
          <h2 className="text-lg font-bold text-foreground">Queue Clear</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            No active leads match this queue filter. Switch to &quot;All My Leads&quot; to browse active pipeline prospects.
          </p>
          <button
            type="button"
            onClick={() => handleQueueTabClick('all_my_leads')}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            View All Active Leads ({queues.all_my_leads.length})
          </button>
        </div>
      ) : (
        <>
          {/* 2. STICKY V0.DEV DEEP CHARCOAL-EMERALD INK LEAD COMMAND CONSOLE */}
          <div className="sticky top-14 z-30 -mx-3 px-3 md:-mx-5 md:px-5 pt-0.5 pb-0 bg-background/95 backdrop-blur-sm space-y-1.5">
          <section
            aria-label="Active lead command console"
            className="rounded-2xl border border-[#1E2E2A] bg-[#0E1715] text-white shadow-sm overflow-hidden transition-all duration-200 ease-out"
          >
            {isBannerCompact ? (
              /* Balanced 2-Row Sticky Dark-Ink Bar (~96-104px) */
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-[#16332B] text-[11px] font-bold text-emerald-300">
                      {getFirmInitials(currentLead.firmName)}
                    </span>
                    <h1 className="text-base font-semibold tracking-tight text-white truncate max-w-[240px]">
                      {currentLead.firmName}
                    </h1>
                    <button
                      type="button"
                      onClick={handleCopyPhone}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#16221F] px-2 py-0.5 text-xs font-mono font-medium text-white hover:bg-white/10 cursor-pointer"
                    >
                      <Phone className="size-3 text-emerald-400" />
                      {currentLead.phoneNormalized}
                      {copiedPhone ? (
                        <Check className="size-3 text-emerald-400" />
                      ) : (
                        <Copy className="size-3 text-slate-400" />
                      )}
                    </button>
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 font-medium">
                      <span className="size-1.5 rounded-full bg-emerald-400" />
                      {formatLeadStageLabel(currentLead.stage)}
                    </span>
                    {sla?.isSlaBreached && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-300">
                        <span className="size-1.5 rounded-full bg-rose-400" />
                        SLA breached
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleCallNow}
                      className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold text-white cursor-pointer ${
                        isTimerRunning
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : 'bg-[#108A68] hover:bg-[#0D7557]'
                      }`}
                    >
                      <PhoneCall className="size-3" />
                      {isTimerRunning ? 'End call' : 'Call now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/leads/proforma?leadId=${currentLead.id}`)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/15 bg-white/10 hover:bg-white/15 px-2.5 text-[11px] font-medium text-white cursor-pointer"
                    >
                      <FileSpreadsheet className="size-3" />
                      <span>Proforma</span>
                      {currentCart.length > 0 && (
                        <span className="rounded bg-emerald-500/30 px-1 text-[9.5px] font-mono font-bold text-emerald-200 tabular-nums">
                          {currentCart.length}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditLeadOpen(true)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-transparent hover:border-white/15 hover:bg-white/10 px-2 text-[11px] font-medium text-slate-200 cursor-pointer"
                    >
                      <Edit3 className="size-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConvertLead(currentLead)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-transparent hover:border-white/15 hover:bg-white/10 px-2 text-[11px] font-medium text-emerald-300 cursor-pointer"
                    >
                      <UserCheck className="size-3" />
                      <span>Convert</span>
                    </button>
                    <button
                      type="button"
                      title="Expand full console"
                      onClick={() => setBannerForceExpanded(true)}
                      className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-white/15 bg-white/5 px-2 text-[10.5px] font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
                    >
                      <span>Expand</span>
                      <ChevronDown className="size-3" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-white/[0.03] px-4 py-1.5 text-[11px]">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-300 tabular-nums">
                    <span>
                      Readiness <strong className="text-white font-mono">{currentLead.readinessScore}/100</strong>
                    </span>
                    <span className="text-white/20">·</span>
                    <span>
                      Est. <strong className="text-white font-mono">{formatINR(currentLead.expectedFirstOrderValue)}</strong>
                    </span>
                    <span className="text-white/20">·</span>
                    <span
                      className={
                        availability?.availabilityStatus === 'Locked'
                          ? 'text-amber-300 font-medium'
                          : 'text-emerald-300 font-medium'
                      }
                    >
                      {availability?.availabilityStatus === 'Locked'
                        ? 'Occupied'
                        : availability?.availabilityStatus === 'Non-Monopoly Open'
                          ? 'Non-monopoly open'
                          : 'Vacant monopoly'}
                    </span>
                  </div>

                  {lastCallSummary && (
                    <div
                      title={lastCallSummary}
                      className="inline-flex max-w-full lg:max-w-[440px] items-center gap-2 min-w-0 text-[11px]"
                    >
                      <span className="font-mono text-[9.5px] uppercase tracking-wider text-slate-400 shrink-0">
                        Last contact
                      </span>
                      <span className="truncate text-slate-100">{lastCallSummary}</span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Full Viewport-Adaptive Executive Ink Console (Generous >=1440x820, Compact on Laptops) */
              <>
                <div className="px-5 py-3 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-4 space-y-2">
                  {/* Top Row: Monogram + Identity Left, Executive Actions Right */}
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-[#16332B] text-sm font-bold text-emerald-300">
                        {getFirmInitials(currentLead.firmName)}
                      </span>
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <h1 className="text-xl xl:text-2xl font-semibold tracking-tight text-white truncate max-w-full">
                          {currentLead.firmName}
                        </h1>
                        <button
                          type="button"
                          onClick={handleCopyPhone}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#16221F] px-2.5 py-1 text-sm font-mono font-medium text-white hover:bg-white/10 cursor-pointer"
                        >
                          <Phone className="size-3.5 text-emerald-400" />
                          {currentLead.phoneNormalized}
                          {copiedPhone ? (
                            <Check className="size-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="size-3.5 text-slate-400" />
                          )}
                        </button>
                        {sla?.isSlaBreached && (
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
                            <span className="size-1.5 rounded-full bg-rose-400" />
                            SLA breached
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleCallNow}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white transition-colors cursor-pointer ${
                          isTimerRunning
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : 'bg-[#108A68] hover:bg-[#0D7557]'
                        }`}
                      >
                        <PhoneCall className="size-3.5" />
                        {isTimerRunning ? 'End call' : 'Call now'}
                      </button>

                      <button
                        type="button"
                        onClick={() => navigate(`/leads/proforma?leadId=${currentLead.id}`)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 hover:bg-white/15 px-3 text-xs font-medium text-white transition-colors cursor-pointer"
                      >
                        <FileSpreadsheet className="size-3.5" />
                        <span className="hidden sm:inline">Generate proforma</span>
                        <span className="sm:hidden">Proforma</span>
                        {currentCart.length > 0 && (
                          <span className="rounded bg-emerald-500/30 px-1.5 text-[10px] font-mono font-bold text-emerald-200 tabular-nums">
                            {currentCart.length}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setEditLeadOpen(true)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent hover:border-white/15 hover:bg-white/10 px-2.5 text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        <Edit3 className="size-3.5" />
                        <span className="hidden xl:inline">Edit lead</span>
                        <span className="xl:hidden">Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConvertLead(currentLead)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent hover:border-white/15 hover:bg-white/10 px-2.5 text-xs font-medium text-emerald-300 cursor-pointer"
                      >
                        <UserCheck className="size-3.5" />
                        <span className="hidden xl:inline">Convert &amp; onboard</span>
                        <span className="xl:hidden">Convert</span>
                      </button>

                      {isBannerScrolled && (
                        <button
                          type="button"
                          title="Collapse to compact 2-row bar"
                          onClick={() => setBannerForceExpanded(false)}
                          className="inline-flex size-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 cursor-pointer"
                        >
                          <ChevronDown className="size-3.5 rotate-180" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Clean Dot-Separated Metadata Line */}
                  <p className="text-xs text-slate-300/90 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-[52px]">
                    <span className="font-mono text-slate-200">{currentLead.leadCode}</span>
                    <span className="text-white/25">·</span>
                    <span>{currentLead.contactPerson}</span>
                    <span className="text-white/25">·</span>
                    <span>{formatBusinessProfileLabel(currentLead.businessProfile)}</span>
                    <span className="text-white/25">·</span>
                    <span>
                      {currentLead.district && currentLead.state
                        ? `${currentLead.district}, ${currentLead.state}`
                        : currentLead.rawLocationHint
                          ? `Location pending (${currentLead.rawLocationHint})`
                          : 'Location pending'}
                    </span>
                    <span className="text-white/25">·</span>
                    <span className="inline-flex items-center gap-1.5 text-white font-medium">
                      <span className="size-1.5 rounded-full bg-emerald-400" />
                      {formatLeadStageLabel(currentLead.stage)}
                    </span>
                    <span className="text-white/25">·</span>
                    <span className="tabular-nums">
                      {leadInteractionStats.callsMade} {leadInteractionStats.callsMade === 1 ? 'call' : 'calls'}
                    </span>
                    {ageInfo && (
                      <>
                        <span className="text-white/25">·</span>
                        <span className="tabular-nums">{ageInfo.daysOld}d old</span>
                      </>
                    )}
                  </p>

                  {/* Translucent Inline Quick Confirm Bar (Only when Location/Firm Pending) */}
                  <div className="pt-0.5">
                    <QuickConfirmLeadBar lead={currentLead} />
                  </div>
                </div>

                {/* 4-Cell Divided Metric Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-white/10 divide-x divide-y lg:divide-y-0 divide-white/10">
                  <div className="px-4 py-2 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-3.5">
                    <p className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-400">
                      Readiness
                    </p>
                    <p className="mt-0.5 text-lg font-semibold text-white tabular-nums leading-tight">
                      {currentLead.readinessScore}{' '}
                      <span className="text-xs font-normal text-slate-400">/100</span>
                    </p>
                    <div className="mt-1.5 h-[3px] w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#10B981]"
                        style={{ width: `${Math.min(100, currentLead.readinessScore)}%` }}
                      />
                    </div>
                  </div>

                  <div className="px-4 py-2 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-3.5">
                    <p className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-400">
                      Application
                    </p>
                    <p className="mt-0.5 text-[13px] font-semibold text-white truncate">
                      {currentLead.licenseReadiness || 'Pending verification'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                      {ageInfo ? `Updated ${ageInfo.formattedDate}` : 'License gate active'}
                    </p>
                  </div>

                  <div className="px-4 py-2 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-3.5">
                    <p className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-400">
                      Estimated order
                    </p>
                    <p className="mt-0.5 text-lg font-semibold text-white font-mono tabular-nums leading-tight">
                      {formatINR(currentLead.expectedFirstOrderValue)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                      {currentLead.interestedSegments.join(' · ') || 'General range'}
                    </p>
                  </div>

                  <div className="px-4 py-2 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-3.5">
                    <p className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-400">
                      Standing
                    </p>
                    <p
                      className={`mt-0.5 text-[13px] font-semibold truncate ${
                        availability?.availabilityStatus === 'Locked'
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {availability?.availabilityStatus === 'Locked'
                        ? 'Occupied'
                        : availability?.availabilityStatus === 'Non-Monopoly Open'
                          ? 'Non-monopoly open'
                          : 'Vacant monopoly'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400 flex items-center gap-1.5 truncate">
                      <span>{isDndBlocked ? 'DPDP opted out' : 'DPDP opt-in on file'}</span>
                      <span>·</span>
                      <button
                        type="button"
                        disabled={isTogglingDnd}
                        onClick={() => void handleToggleDndOptOut()}
                        className="text-slate-300 underline-offset-2 hover:underline hover:text-white cursor-pointer"
                      >
                        {isDndBlocked ? 'Restore' : 'Opt out'}
                      </button>
                    </p>
                  </div>
                </div>

                {/* Integrated LAST CONTACT Footer Strip */}
                {lastCallSummary && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-white/[0.03] px-5 py-1.5 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-2.5 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-400 shrink-0">
                        Last contact
                      </span>
                      <span className="text-slate-100 truncate" title={lastCallSummary}>
                        {lastCallSummary}
                      </span>
                    </div>
                    {lastCallTimestamp && (
                      <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                        {lastCallTimestamp}
                      </span>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          {/* 3. CLEAN UNDERLINE TAB BAR PINNED DIRECTLY BENEATH CONSOLE */}
          <div className="border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1 px-1">
            {mainTabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'border-[#0E1715] dark:border-emerald-400 text-[#0E1715] dark:text-white'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{t.label}</span>
                  {t.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0 font-mono text-[10px] font-semibold tabular-nums ${
                        active
                          ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          </div>

          {/* TAB 1: OVERVIEW & PITCH (100% FULL WIDTH — NO RIGHT RAIL) */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* 1. Compact Special Rate / Scheme Approval Status Strip */}
              <div className="card-base px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <BadgePercent className="size-4 text-primary shrink-0" />
                  <span className="text-xs font-bold text-foreground">
                    Special Rate / Scheme Approvals:
                  </span>
                  {leadApprovalHistory.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      Standard company PTR/PTS rates active for {currentLead.firmName}.
                    </span>
                  ) : (
                    leadApprovalHistory.slice(0, 3).map((req) => (
                      <span
                        key={req.id}
                        title={req.decisionNote || req.requestedOffer}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${APPROVAL_PILL_STYLE[req.status]}`}
                      >
                        {req.requestCode} · {req.status}: {req.productSummary} ({req.requestedOffer})
                      </span>
                    ))
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setApprovalModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/35 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 cursor-pointer shrink-0"
                >
                  <Plus className="size-3.5" />
                  Request Approval
                </button>
              </div>

              {/* 2. Demanding Requirements Compact Bar */}
              <div className="card-base p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-primary" />
                    <h2 className="text-sm font-bold text-foreground">
                      Demanding Requirements &amp; Requested Molecules
                    </h2>
                  </div>

                  <form onSubmit={handleAddMolecule} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newMoleculeInput}
                      onChange={(e) => setNewMoleculeInput(e.target.value)}
                      placeholder="+ Add Molecule (e.g. Cefixime 200)"
                      className="w-56 rounded-lg border border-input bg-background px-2.5 py-1 text-xs text-foreground"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-primary px-3 py-1 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                    >
                      Add
                    </button>
                  </form>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(currentLead.demandedMolecules || []).length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      No molecules recorded yet — add molecules the prospect asks for on the call.
                    </span>
                  ) : (
                    currentLead.demandedMolecules.map((mol) => (
                      <span
                        key={mol}
                        className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-bold text-primary"
                      >
                        {mol}
                        <button
                          type="button"
                          onClick={() => void removeDemandedMolecule(currentLead.id, mol)}
                          className="rounded-full hover:bg-primary/20 p-0.5 cursor-pointer"
                          title="Remove molecule"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>

                <div className="rounded-lg border border-border bg-muted/35 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  {editingDemandNotes ? (
                    <div className="flex-1 flex items-center gap-2">
                      <input
                        type="text"
                        value={demandNotesDraft}
                        onChange={(e) => setDemandNotesDraft(e.target.value)}
                        className="flex-1 rounded border border-input bg-background px-2.5 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveDemandNotes()}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingDemandNotes(false)}
                        className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-muted-foreground">
                        <strong className="text-foreground">Demand Notes:</strong>{' '}
                        {currentLead.demandNotes || 'No custom requirement notes captured yet.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setEditingDemandNotes(true)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0"
                      >
                        <Edit3 className="size-3" />
                        Edit
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* 3. Top Demanding Products Full-Width Card (3 Switchable Sub-Tabs + + Proforma) */}
              <div className="card-base overflow-hidden">
                <div className="border-b border-border px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'company_top', label: 'Company Top Demanding' },
                        { id: 'segment_top', label: 'Prospect Segment Top SKUs' },
                        { id: 'full_catalog', label: 'Full Catalog' },
                      ] as { id: ProductSubTabId; label: string }[]
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setProductSubTab(st.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                          productSubTab === st.id
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder="Search Brand / Salt..."
                        className="w-52 rounded-lg border border-input bg-background pl-8 pr-2.5 py-1.5 text-xs text-foreground"
                      />
                    </div>

                    {currentCart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => navigate(`/leads/proforma?leadId=${currentLead.id}`)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
                      >
                        <FileSpreadsheet className="size-3.5" />
                        Open Proforma ({currentCart.length})
                      </button>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-bold">Brand &amp; Salt Composition</th>
                        <th className="px-3 py-2.5 text-left font-bold">Segment</th>
                        <th className="px-3 py-2.5 text-left font-bold">Packing</th>
                        <th className="px-3 py-2.5 text-right font-bold">MRP</th>
                        <th className="px-3 py-2.5 text-right font-bold">PTR</th>
                        <th className="px-3 py-2.5 text-right font-bold">PTS</th>
                        <th className="px-3 py-2.5 text-left font-bold">Scheme</th>
                        <th className="px-4 py-2.5 text-right font-bold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {displayedProducts.map(({ product, matchReason }) => {
                        const inProforma = currentCartIds.has(product.id);
                        return (
                          <tr
                            key={product.id}
                            className={
                              matchReason === 'Matches Demanded Salt'
                                ? 'bg-emerald-50/45 dark:bg-emerald-950/15'
                                : 'hover:bg-muted/30'
                            }
                          >
                            <td className="px-4 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {product.demandRank && product.demandRank <= 5 && (
                                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                    #{product.demandRank} Top
                                  </span>
                                )}
                                <span className="font-bold text-foreground">{product.brandName}</span>
                                {matchReason === 'Matches Demanded Salt' && (
                                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                    Salt Match
                                  </span>
                                )}
                                {product.isNewLaunch && (
                                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                                    New
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setUsesModalBrand({
                                      brand: product.brandName,
                                      uses: product.clinicalUses || [],
                                    })
                                  }
                                  title="View Medical Uses"
                                  className="text-muted-foreground hover:text-primary cursor-pointer"
                                >
                                  <Info className="size-3.5" />
                                </button>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-0.5">
                                {product.composition}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 font-medium text-foreground whitespace-nowrap">
                              {product.segment}
                            </td>
                            <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                              {product.packing}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">{formatINR(product.mrp)}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{formatINR(product.ptr)}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-primary">
                              {formatINR(product.pts)}
                            </td>
                            <td className="px-3 py-2.5">
                              {product.schemeLabel ? (
                                <span className="inline-flex rounded border border-emerald-500/35 bg-emerald-50/80 dark:bg-emerald-950/35 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                                  {product.schemeLabel}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">Standard</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => toggleProformaCartSku(currentLead.id, product)}
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                                  inProforma
                                    ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20'
                                }`}
                              >
                                {inProforma ? (
                                  <>
                                    <Check className="size-3.5" />
                                    Queued
                                  </>
                                ) : (
                                  <>
                                    <Plus className="size-3.5" />
                                    Proforma
                                  </>
                                )}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. Current Schemes, Offers & Yearly Incentive Slabs (2 Side-by-Side Equal-Height Panels) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                {/* Left Panel: Management-Posted Schemes & Franchise Offers (NO WhatsApp button) */}
                <div className="card-base p-4 flex flex-col">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5 mb-3">
                    <div className="flex items-center gap-2">
                      <Gift className="size-4 text-emerald-600 dark:text-emerald-400" />
                      <h3 className="text-sm font-bold text-foreground">
                        Current Schemes &amp; Franchise Offers
                      </h3>
                    </div>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          selectWorkspace('partner_crm');
                          navigate('/admin?tab=usps');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                      >
                        <Settings2 className="size-3" />
                        Manage in Admin
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5 flex-1">
                    {activeOffers.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No active franchise offers published in Admin Governance Panel yet.
                      </p>
                    ) : (
                      activeOffers.map((offer) => (
                        <div
                          key={offer.id}
                          className="rounded-xl border border-emerald-500/25 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-foreground">{offer.title}</span>
                            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                              {offer.badgeTag}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            {offer.description}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Right Panel: Yearly Incentive Slabs (FY 2026-27) */}
                <div className="card-base p-4 flex flex-col">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5 mb-3">
                    <div className="flex items-center gap-2">
                      <Award className="size-4 text-amber-600 dark:text-amber-400" />
                      <h3 className="text-sm font-bold text-foreground">
                        Yearly Incentive Slabs (FY 2026-27)
                      </h3>
                    </div>
                    <span className="text-[11px] font-semibold text-muted-foreground">
                      Annual Turnover Bonus
                    </span>
                  </div>

                  <div className="space-y-2 flex-1">
                    {activeIncentiveSlabs.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No incentive slabs configured yet.
                      </p>
                    ) : (
                      activeIncentiveSlabs.map((slab) => (
                        <div
                          key={slab.id}
                          className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-extrabold text-foreground">
                                {slab.slabName}
                              </span>
                              <span className="rounded-md bg-background border border-border px-2 py-0.5 text-[10px] font-mono font-bold text-foreground">
                                {formatLakhs(slab.minAnnualTurnover)}
                                {slab.maxAnnualTurnover
                                  ? ` – ${formatLakhs(slab.maxAnnualTurnover)}`
                                  : '+'}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                              {slab.bonusReward}
                            </p>
                          </div>

                          <span className="shrink-0 rounded-full border border-amber-500/35 bg-amber-50/80 dark:bg-amber-950/35 px-2.5 py-1 text-xs font-extrabold text-amber-800 dark:text-amber-300 tabular-nums">
                            {slab.incentivePercent}% Incentive
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: ACTIVITY & CALL LOG (V0.DEV 2-COLUMN CONSOLE + STICKY RIGHT RAIL) */}
          {activeTab === 'activity' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left 7/8 cols: Salt & Product Rate Check + Account Activity Timeline */}
              <div className="lg:col-span-7 xl:col-span-8 space-y-4 min-w-0">
                <SaltProductQuickSearch
                  products={pitchCatalogProducts}
                  cartIds={currentCartIds}
                  onToggleProforma={(product) => toggleProformaCartSku(currentLead.id, product)}
                />

                <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Activity className="size-4 text-[#0F6B54] dark:text-emerald-400" />
                      <h2 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                        Account activity
                      </h2>
                      <span className="font-mono text-[10.5px] font-semibold text-slate-400 tabular-nums">
                        ({leadActivitiesFiltered.length})
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        ['all', 'Calls', 'Samples', 'Proformas', 'Approvals', 'Monopoly Locks'] as TimelineFilterId[]
                      ).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setTimelineFilter(f)}
                          className={`rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors cursor-pointer ${
                            timelineFilter === f
                              ? 'bg-[#0E1715] dark:bg-[#0F6B54] text-white'
                              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900'
                          }`}
                        >
                          {f === 'all' ? 'All activity' : f}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
                    {leadActivitiesFiltered.length === 0 ? (
                      <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                        No interactions matching &ldquo;{timelineFilter}&rdquo; recorded yet for {currentLead.firmName}.
                      </div>
                    ) : (
                      leadActivitiesFiltered.map((act) => (
                        <div key={act.id} className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                {act.activityType}
                              </span>
                              {act.outcome && (
                                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {act.outcome}
                                </span>
                              )}
                              {act.durationSeconds ? (
                                <span className="font-mono text-[10.5px] text-[#0F6B54] dark:text-emerald-400">
                                  {formatDurationMmSs(act.durationSeconds)}
                                </span>
                              ) : null}
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                              {act.notes || act.outcome || 'Activity logged'}
                            </p>
                            <p className="text-[10.5px] text-slate-400 dark:text-slate-500">
                              By {act.performedBy}
                            </p>
                          </div>

                          <span className="font-mono text-[10.5px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                            {new Date(act.createdAt).toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              hour: 'numeric',
                              minute: '2-digit',
                              hour12: true,
                            })}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Right 5/4 cols: Sticky Log Call & Next Action Rail */}
              <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-[190px] rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <div className="flex items-center gap-2">
                    <PhoneCall className="size-4 text-[#0F6B54] dark:text-emerald-400" />
                    <h2 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                      Log call &amp; next action
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSampleModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                  >
                    <Truck className="size-3.5 text-[#0F6B54] dark:text-emerald-400" />
                    Dispatch sample
                  </button>
                </div>

                {/* Single Unified Synced TALK-TIME STOPWATCH */}
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Talk-time stopwatch
                    </span>
                    <span className={`font-mono text-base font-bold tabular-nums ${isTimerRunning ? 'text-[#0F6B54] dark:text-emerald-400' : 'text-slate-900 dark:text-white'}`}>
                      {formatDurationMmSs(callDurationSecs)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsTimerRunning((r) => !r)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          isTimerRunning
                            ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                            : 'bg-[#0F6B54] text-white hover:bg-[#0D5B47]'
                        }`}
                      >
                        {isTimerRunning ? <Pause className="size-3" /> : <Play className="size-3" />}
                        {isTimerRunning ? 'Pause' : callDurationSecs > 0 ? 'Resume' : 'Start'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsTimerRunning(false);
                          setCallDurationSecs(0);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                      >
                        <RotateCcw className="size-3" />
                        Reset
                      </button>
                    </div>

                    <div className="flex items-center gap-1 text-[11px] text-slate-500">
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={Math.floor(callDurationSecs / 60)}
                        onChange={(e) => {
                          const mins = Math.max(0, Number(e.target.value) || 0);
                          setCallDurationSecs(mins * 60 + (callDurationSecs % 60));
                        }}
                        className="w-11 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1 py-0.5 text-center font-mono text-foreground"
                      />
                      <span>m</span>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        value={callDurationSecs % 60}
                        onChange={(e) => {
                          const secs = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                          setCallDurationSecs(Math.floor(callDurationSecs / 60) * 60 + secs);
                        }}
                        className="w-11 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1 py-0.5 text-center font-mono text-foreground"
                      />
                      <span>s</span>
                    </div>
                  </div>
                </div>

                {/* Call Outcome & Auto-Stage 2x3 Tile Grid */}
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Call outcome &amp; auto-stage
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {UNIFIED_CALL_OUTCOMES.map((opt, idx) => {
                      const active = selectedOutcomeIdx === idx;
                      return (
                        <button
                          key={opt.outcome}
                          type="button"
                          onClick={() => {
                            setSelectedOutcomeIdx(idx);
                            if (opt.defaultFollowupHours !== null) {
                              applyFollowupPresetHours(opt.defaultFollowupHours);
                            }
                          }}
                          className={`relative rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#0F6B54] bg-emerald-50/60 dark:bg-emerald-950/35 text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <p className="text-[11.5px] font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                              {opt.outcome}
                            </p>
                            {active && (
                              <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-[#0F6B54] text-white">
                                <Check className="size-2.5" />
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] font-medium text-[#0F6B54] dark:text-emerald-400 mt-0.5">
                            {opt.stageHint}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Manual Stage Override Toggle */}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setOverrideStageOpen((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                        overrideStageOpen
                          ? 'border-[#0E1715] bg-[#0E1715] text-white dark:border-emerald-500 dark:bg-emerald-700'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      <SlidersHorizontal className="size-3" />
                      <span>Override stage manually</span>
                      <ChevronDown className={`size-3 transition-transform ${overrideStageOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {overrideStageOpen && (
                      <select
                        value={manualStage}
                        onChange={(e) => setManualStage((e.target.value as LeadStage) || '')}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-foreground"
                      >
                        <option value="">Use Outcome Auto-Stage ({selectedOutcome.stageHint})</option>
                        {LEAD_STAGES.filter((s) => s !== 'Converted').map((st) => (
                          <option key={st} value={st}>
                            {formatLeadStageLabel(st)}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {effectiveNextStage === 'Lost' && (
                    <div className="pt-1">
                      <label className="text-[10px] font-bold uppercase text-rose-600">
                        Lost reason
                      </label>
                      <select
                        value={lostReason}
                        onChange={(e) => setLostReason(e.target.value)}
                        className="mt-0.5 w-full rounded-lg border border-rose-500/40 bg-background px-2.5 py-1.5 text-xs"
                      >
                        {LEAD_LOST_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Next Follow-Up */}
                {effectiveNextStage !== 'Lost' && (
                  <div className="space-y-1">
                    <label className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Next follow-up
                    </label>
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => applyFollowupPresetHours(2)}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[10.5px] font-medium hover:bg-slate-100 cursor-pointer"
                      >
                        +2h
                      </button>
                      <button
                        type="button"
                        onClick={() => applyFollowupPresetHours(null, true)}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[10.5px] font-medium hover:bg-slate-100 cursor-pointer"
                      >
                        Tmr 11 AM
                      </button>
                      <button
                        type="button"
                        onClick={() => applyFollowupPresetHours(72)}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[10.5px] font-medium hover:bg-slate-100 cursor-pointer"
                      >
                        +3d
                      </button>
                    </div>
                    <input
                      type="datetime-local"
                      value={nextFollowup}
                      onChange={(e) => setNextFollowup(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-foreground"
                    />
                  </div>
                )}

                {/* Call Notes + Voice Dictation */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Call notes
                    </label>
                    <button
                      type="button"
                      onClick={handleToggleDictation}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                        isListening
                          ? 'bg-rose-600 text-white animate-pulse'
                          : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {isListening ? <MicOff className="size-3" /> : <Mic className="size-3" />}
                      {isListening ? 'Stop' : 'Dictate'}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                    placeholder="Capture distributor feedback, demanded products, opening order budget..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-foreground focus:border-[#0F6B54] focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>

                {/* Auto-Advance + Primary Deep Emerald Save CTA */}
                <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoAdvance}
                    onChange={(e) => setAutoAdvance(e.target.checked)}
                    className="size-3.5 rounded border-slate-300 text-[#0F6B54]"
                  />
                  Auto-advance on save
                </label>

                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    disabled={isLoggingCall}
                    onClick={() => void handleLogCall(true)}
                    className="w-full rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] py-2.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isLoggingCall ? 'Saving...' : 'Save & next lead →'}
                  </button>
                  <button
                    type="button"
                    disabled={isLoggingCall}
                    onClick={() => void handleLogCall(false)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                  >
                    Save &amp; stay on this lead
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: TERRITORY CONTEXT (UNIFIED LIVE INDIA WEATHER + FRESH TIERED NEWS) */}
          {activeTab === 'territory' && (
            <LocalAreaPulseCard
              city={currentLead.cityTown || currentLead.district || undefined}
              district={currentLead.district || undefined}
              state={currentLead.state || undefined}
            />
          )}

          {/* TAB 4: PROFORMA INVOICES & APPROVALS */}
          {activeTab === 'proformas' && (
            <div className="space-y-4">
              {/* Saved Proformas Table */}
              <div className="card-base overflow-hidden">
                <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="size-4 text-primary" />
                    <h2 className="text-sm font-bold text-foreground">
                      Saved Proforma Invoices ({leadSavedProformas.length})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/leads/proforma?leadId=${currentLead.id}`)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                    New Proforma
                  </button>
                </div>

                {leadSavedProformas.length === 0 ? (
                  <div className="p-8 text-center text-xs text-muted-foreground">
                    No Proforma Invoices created for {currentLead.firmName} yet. Click &quot;New Proforma&quot; or queue SKUs from Overview &amp; Pitch.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                        <tr>
                          <th className="px-4 py-2.5 text-left font-bold">Proforma No.</th>
                          <th className="px-3 py-2.5 text-left font-bold">Date</th>
                          <th className="px-3 py-2.5 text-left font-bold">SKUs</th>
                          <th className="px-3 py-2.5 text-right font-bold">Grand Total ₹</th>
                          <th className="px-3 py-2.5 text-left font-bold">Status</th>
                          <th className="px-4 py-2.5 text-right font-bold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {leadSavedProformas.map((pf) => (
                          <tr key={pf.id} className="hover:bg-muted/30">
                            <td className="px-4 py-2.5 font-mono font-bold text-foreground">
                              {pf.proformaNumber}
                            </td>
                            <td className="px-3 py-2.5 text-muted-foreground">
                              {new Date(pf.createdAt).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </td>
                            <td className="px-3 py-2.5">
                              {pf.items.length} SKU(s) · {pf.rateBasis}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-foreground">
                              {formatINR(pf.grandTotal)}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="inline-flex rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-bold">
                                {pf.status}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/leads/proforma?leadId=${currentLead.id}&proformaId=${pf.id}`,
                                  )
                                }
                                className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-muted cursor-pointer"
                              >
                                Edit / View
                              </button>
                              <AdminPiDeleteButton
                                proforma={pf}
                                onChanged={() => void refreshLeads()}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  openProformaPrintWindow({
                                    proforma: pf,
                                    company,
                                    isPendingApprovalWatermark:
                                      pf.status === 'Pending Approval' ||
                                      pf.items.some((it) => it.requiresApproval),
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                              >
                                <Download className="size-3" />
                                PDF
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Approval Requests History Table */}
              <div className="card-base overflow-hidden">
                <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="size-4 text-amber-600 dark:text-amber-400" />
                    <h2 className="text-sm font-bold text-foreground">
                      Special Rate &amp; Scheme Approval Requests ({leadApprovalHistory.length})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setApprovalModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/35 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
                  >
                    <Send className="size-3.5" />
                    New Request
                  </button>
                </div>

                {leadApprovalHistory.length === 0 ? (
                  <div className="p-8 text-center text-xs text-muted-foreground">
                    No special rate or scheme approval requests submitted for this lead.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                        <tr>
                          <th className="px-4 py-2.5 text-left font-bold">Request Code</th>
                          <th className="px-3 py-2.5 text-left font-bold">Type &amp; Product</th>
                          <th className="px-3 py-2.5 text-left font-bold">Standard vs Requested</th>
                          <th className="px-3 py-2.5 text-left font-bold">Routed To</th>
                          <th className="px-3 py-2.5 text-left font-bold">Status</th>
                          <th className="px-4 py-2.5 text-left font-bold">Decision Note &amp; Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {leadApprovalHistory.map((req) => (
                          <tr key={req.id} className="hover:bg-muted/30">
                            <td className="px-4 py-2.5 font-mono font-bold text-foreground">
                              {req.requestCode}
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="font-bold text-foreground">{req.requestType}</p>
                              <p className="text-[11px] text-muted-foreground">{req.productSummary}</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="text-muted-foreground">{req.standardOffer}</span>{' '}
                              <span className="font-bold text-primary">→ {req.requestedOffer}</span>
                            </td>
                            <td className="px-3 py-2.5 font-semibold">{req.routedTo}</td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${APPROVAL_PILL_STYLE[req.status]}`}
                              >
                                {req.status}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground">
                              {req.decisionNote ? (
                                <span>
                                  <strong className="text-foreground">{req.decisionNote}</strong>{' '}
                                  ({req.decidedBy})
                                </span>
                              ) : (
                                'Awaiting review'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* STICKY BOTTOM NAVIGATION FOOTER ACROSS ALL 4 TABS */}
      {activeQueue.length > 0 && (
        <div className="sticky bottom-2 z-20 rounded-xl border border-border bg-card/95 backdrop-blur-md px-4 py-2.5 shadow-lg space-y-2">
          {safeIndex >= activeQueue.length - 1 && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-900 dark:text-emerald-200"
            >
              <span className="font-semibold">
                End of queue reached ({activeQueue.length}/{activeQueue.length})
              </span>
              <div className="flex items-center gap-2">
                {activeQueue.length > 1 && (
                  <button
                    type="button"
                    onClick={() => jumpToQueueIndex(0)}
                    className="rounded-md border border-emerald-500/40 bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    Back to #1
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/leads/dashboard')}
                  className="rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                >
                  Return to Dashboard
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeIndex <= 0}
                onClick={() => stepLead(-1)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="size-3.5" />
                Previous
              </button>
              <span className="px-2 text-xs font-bold text-foreground tabular-nums">
                Lead {safeIndex + 1} / {activeQueue.length}
              </span>
              <button
                type="button"
                disabled={safeIndex >= activeQueue.length - 1}
                onClick={() => stepLead(1)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Next
                <ChevronRight className="size-3.5" />
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
                className="rounded border-input text-primary"
              />
              Auto-advance on save
            </label>
          </div>
        </div>
      )}

      {/* MODALS & DRAWERS */}
      {usesModalBrand && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">
                {usesModalBrand.brand} — Medical Uses
              </h3>
              <button
                type="button"
                onClick={() => setUsesModalBrand(null)}
                className="rounded p-1 hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <ul className="space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
              {usesModalBrand.uses.length > 0 ? (
                usesModalBrand.uses.map((u) => <li key={u}>{u}</li>)
              ) : (
                <li>Standard therapeutic indications as per approved composition label.</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {sampleModalOpen && currentLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleDispatchSample}
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Package className="size-4 text-primary" />
                Dispatch Sample Kit — {currentLead.firmName}
              </h3>
              <button
                type="button"
                onClick={() => setSampleModalOpen(false)}
                className="rounded p-1 hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-muted-foreground">Kit Type</label>
                <select
                  value={kitType}
                  onChange={(e) => setKitType(e.target.value as LeadKitType)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                >
                  {KIT_TYPES.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">Courier Partner</label>
                <select
                  value={courierPartner}
                  onChange={(e) => setCourierPartner(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                >
                  {COURIER_PARTNERS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-muted-foreground">AWB / Tracking No.</label>
                <input
                  type="text"
                  value={awbNumber}
                  onChange={(e) => setAwbNumber(e.target.value)}
                  placeholder="Optional (auto-generates if blank)"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSampleModalOpen(false)}
                className="rounded-lg border border-border px-3.5 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isDispatchingKit}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer disabled:opacity-50"
              >
                {isDispatchingKit ? 'Dispatching...' : 'Dispatch Kit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {currentLead && (
        <>
          <MarginSimulatorModal
            isOpen={marginModalOpen}
            onClose={() => setMarginModalOpen(false)}
            prospectFirm={currentLead.firmName}
            initialOrderValue={currentLead.expectedFirstOrderValue}
            onInsertIntoPitch={(summary) => {
              setCallNotes((prev) => (prev ? `${prev}\n${summary}` : summary));
              addToast('Added Margin ROI projection to Call Notes.', 'success');
            }}
          />
          <QuickCollateralDrawer
            isOpen={collateralDrawerOpen}
            onClose={() => setCollateralDrawerOpen(false)}
            lead={currentLead}
          />
          <RequestRateApprovalModal
            isOpen={approvalModalOpen}
            onClose={() => setApprovalModalOpen(false)}
            lead={currentLead}
            initialProductSummary={
              currentCart[0]?.brandName ||
              currentLead.demandedMolecules[0] ||
              'Opening Order Portfolio'
            }
            initialOrderValue={currentLead.expectedFirstOrderValue}
          />
        </>
      )}

      <EditLeadModal
        lead={currentLead}
        isOpen={editLeadOpen}
        onClose={() => setEditLeadOpen(false)}
      />
      <LeadDossierDrawer
        leadId={dossierLeadId}
        onClose={() => setDossierLeadId(null)}
        onOpenConvert={(lead) => setConvertLead(lead)}
      />
      <ConvertLeadWizardModal
        lead={convertLead}
        isOpen={Boolean(convertLead)}
        onClose={() => setConvertLead(null)}
      />
    </div>
  );
};

export default AcquisitionCallModePage;
