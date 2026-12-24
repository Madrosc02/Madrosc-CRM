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
import { resolveResumeQueueIndex, useCallModeSession } from '../../hooks/useCallModeSession';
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
  'priority_sla',
  'due_today',
  'monopoly_expiring',
  'sample_delivered',
  'all_my_leads',
];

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
  const [cursor, setCursor] = useState(0);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [skipCalledToday, setSkipCalledToday] = useState(true);
  const [pinnedLeadId, setPinnedLeadId] = useState<string | null>(() => searchParams.get('leadId'));
  const lastSelfNavLeadIdRef = useRef<string | null>(null);
  const sessionHydratedRef = useRef(false);
  const filtersRestoredRef = useRef(false);
  const [resumeBanner, setResumeBanner] = useState<{ text: string; dismissed: boolean } | null>(null);
  const [activeTab, setActiveTab] = useState<CallModeTabId>('activity');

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
        if (!prev && y > 90) return true;
        if (prev && y < 25) {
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

  // Sync URL ?leadId=... or ?queue=... only for external deep links (never hijack queueFilter on Next/Previous)
  useEffect(() => {
    const paramId = searchParams.get('leadId');
    if (paramId && lastSelfNavLeadIdRef.current !== paramId) {
      lastSelfNavLeadIdRef.current = paramId;
      setPinnedLeadId(paramId);
      setQueueFilter('all_my_leads');
      return;
    }
    const paramQueue = searchParams.get('queue') as QueueFilterId | null;
    if (paramQueue && VALID_QUEUE_FILTERS.includes(paramQueue)) {
      lastSelfNavLeadIdRef.current = null;
      setPinnedLeadId(null);
      setQueueFilter(paramQueue);
      setCursor(0);
    }
  }, [searchParams]);

  // Restore saved queueFilter once when entering without an explicit leadId, queue, or start=1
  useEffect(() => {
    if (filtersRestoredRef.current) return;
    const paramId = searchParams.get('leadId');
    const paramQueue = searchParams.get('queue') as QueueFilterId | null;
    if (paramQueue && VALID_QUEUE_FILTERS.includes(paramQueue)) {
      filtersRestoredRef.current = true;
      sessionHydratedRef.current = true;
      setQueueFilter(paramQueue);
      setPinnedLeadId(null);
      setCursor(0);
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

  const calledLeadIds = useMemo(() => {
    const ids = new Set<string>();
    for (const act of leadActivities) {
      if (act.activityType === 'Call') ids.add(act.leadId);
    }
    for (const l of activeLeads) {
      if ((l.callAttempts || 0) > 0) ids.add(l.id);
    }
    return ids;
  }, [leadActivities, activeLeads]);

  const queues = useMemo(() => {
    const new_uncalled = myLeadsPool
      .filter((l) => !calledLeadIds.has(l.id))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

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
      priority_sla,
      due_today,
      monopoly_expiring,
      sample_delivered,
      all_my_leads: myLeadsPool,
    };
  }, [activeLeads, calledLeadIds, deliveredLeadIds, myLeadsPool]);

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

  // Smart Resume: jump to SAME lead (left midway) or NEXT uncalled lead (completed)
  useEffect(() => {
    if (sessionHydratedRef.current) return;
    if (searchParams.get('leadId') || requestedStartFresh) {
      sessionHydratedRef.current = true;
      return;
    }
    if (activeQueue.length === 0) return;
    if (!sessionRemoteReady && !callSession) return;

    sessionHydratedRef.current = true;
    if (!callSession?.lastEntityId) return;

    const target = resolveResumeQueueIndex(activeQueue, callSession, skipCalledToday);
    if (!target.entity) return;

    lastSelfNavLeadIdRef.current = target.entity.id;
    setPinnedLeadId(target.entity.id);
    setCursor(target.index);

    const calledCount = callSession.calledTodayIds.length;
    const lastLabel = callSession.lastEntityName || 'previous lead';
    const prefix = isFromPreviousDay ? 'Yesterday checkpoint' : 'Resumed';
    const detail =
      target.reason === 'next'
        ? `${prefix} at #${target.index + 1} of ${activeQueue.length} (after ${lastLabel})`
        : `${prefix} at #${target.index + 1} of ${activeQueue.length} (${target.entity.firmName})`;
    setResumeBanner({
      text: `${detail}${calledCount > 0 ? ` · ${calledCount} called today` : ''}`,
      dismissed: false,
    });
  }, [
    activeQueue,
    searchParams,
    requestedStartFresh,
    sessionRemoteReady,
    callSession,
    skipCalledToday,
    isFromPreviousDay,
  ]);

  // Persist current lead checkpoint whenever active lead or queue filter changes
  useEffect(() => {
    if (!currentLead || !sessionHydratedRef.current) return;
    recordPosition({
      entityId: currentLead.id,
      entityName: currentLead.firmName,
      index: safeIndex,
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
    const dt = new Date(latest.createdAt).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    return `${latest.notes || latest.outcome || 'Call logged'} · ${dt}`;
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
    setPinnedLeadId(null);
    setQueueFilter(filterId);
    setCursor(0);
    setSearchParams({}, { replace: true });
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
    if (!isTimerRunning) setIsTimerRunning(true);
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
        activeFilters: { queueFilter },
      });
      addToast(
        `Logged "${selectedOutcome.outcome}" for ${currentLead.firmName}`,
        'success',
      );
      if ((advanceAfterSave || autoAdvance) && safeIndex < activeQueue.length - 1) {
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
    { id: 'new_uncalled', label: 'New Uncalled', count: queues.new_uncalled.length },
    { id: 'priority_sla', label: 'Priority SLA', count: queues.priority_sla.length },
    { id: 'due_today', label: 'Due Today', count: queues.due_today.length },
    { id: 'sample_delivered', label: 'Sample Delivered', count: queues.sample_delivered.length },
    { id: 'all_my_leads', label: 'All My Leads', count: queues.all_my_leads.length },
  ];

  const mainTabs: { id: CallModeTabId; label: string; badge?: number }[] = [
    { id: 'activity', label: 'Activity & Call Log', badge: leadActivitiesFiltered.length || undefined },
    { id: 'overview', label: 'Overview & Pitch', badge: currentCart.length || undefined },
    { id: 'territory', label: 'Territory Context' },
    {
      id: 'proformas',
      label: 'Proforma Invoices & Approvals',
      badge: leadSavedProformas.length + leadApprovalHistory.length || undefined,
    },
  ];

  return (
    <div className="space-y-4 pb-20">
      {/* 1. TOP QUEUE CONTROL BAR (SINGLE COMPACT ROW) */}
      <div className="card-base p-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {queueTabs.map((tab) => {
            const active = queueFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleQueueTabClick(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-background text-foreground'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Persistent Cross-Tab Live Call Timer Pill */}
          <div
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums ${
              isTimerRunning
                ? 'border-emerald-500/40 bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'border-border bg-muted/60 text-foreground'
            }`}
          >
            <span
              className={`size-2 rounded-full ${
                isTimerRunning ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
              }`}
            />
            <span>{isTimerRunning ? 'Live' : 'Ready'}</span>
            <span className="font-mono">{formatDurationMmSs(callDurationSecs)}</span>
            {isTimerRunning ? (
              <>
                <button
                  type="button"
                  onClick={() => setIsTimerRunning(false)}
                  title="Pause Timer"
                  className="rounded p-0.5 hover:bg-background/60 cursor-pointer"
                >
                  <Pause className="size-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsTimerRunning(false);
                    setActiveTab('activity');
                  }}
                  className="ml-0.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  End &amp; Log
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setIsTimerRunning(true)}
                className="inline-flex items-center gap-0.5 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary hover:bg-primary/25 cursor-pointer"
              >
                <Play className="size-2.5" /> Start
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={!currentLead}
            onClick={() => setMarginModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer disabled:opacity-40"
          >
            <Calculator className="size-3.5 text-primary" />
            Margin &amp; ROI
          </button>

          <button
            type="button"
            disabled={!currentLead}
            onClick={() => setCollateralDrawerOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer disabled:opacity-40"
          >
            <FolderKanban className="size-3.5 text-primary" />
            Collaterals
          </button>

          <button
            type="button"
            onClick={() => setBattlecardsDrawerOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
              battlecardsDrawerOpen
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-border bg-background text-foreground hover:bg-muted'
            }`}
          >
            <Swords className="size-3.5 text-amber-600 dark:text-amber-400" />
            Objection Tips
          </button>

          {currentLead && (
            <button
              type="button"
              onClick={() => setDossierLeadId(currentLead.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Open 360° Dossier
            </button>
          )}

          {activeQueue.length > 0 && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 px-1.5 py-1 text-xs">
              <button
                type="button"
                disabled={safeIndex <= 0}
                onClick={() => stepLead(-1)}
                className="rounded p-1 hover:bg-background disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="Previous Lead"
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <span className="px-1.5 font-semibold tabular-nums">
                {safeIndex + 1} / {activeQueue.length}
              </span>
              <button
                type="button"
                disabled={safeIndex >= activeQueue.length - 1}
                onClick={() => stepLead(1)}
                className="rounded p-1 hover:bg-background disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="Next Lead"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Smart Resume Top Pill */}
      {resumeBanner && !resumeBanner.dismissed && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-900 dark:text-emerald-200">
          <span className="font-semibold">{resumeBanner.text}</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipCalledToday}
                onChange={(e) => setSkipCalledToday(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-emerald-500/40 text-emerald-600"
              />
              Skip Called Today ({calledTodayCount})
            </label>
            <button
              type="button"
              onClick={() => {
                restartSession({ queueFilter });
                setResumeBanner(null);
                jumpToQueueIndex(0);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <RotateCcw className="size-3" />
              Restart from #1
            </button>
            <button
              type="button"
              aria-label="Dismiss resume banner"
              onClick={() => setResumeBanner((prev) => (prev ? { ...prev, dismissed: true } : null))}
              className="rounded p-0.5 hover:bg-emerald-500/20 cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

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
          {/* 2. STICKY DEEP EXECUTIVE PINE-EMERALD BANNER + PINNED 4-TAB BAR */}
          <div className="sticky top-14 z-30 -mx-4 px-4 md:-mx-6 md:px-6 pt-1 pb-0 bg-background/95 backdrop-blur-sm space-y-2">
          <section
            className={`rounded-2xl border border-[#1E5C5E] bg-gradient-to-r from-[#0B2829] via-[#0F3A3C] to-[#134B4E] text-white shadow-md dark:border-[#1E5C5E] dark:from-[#0B2829] dark:via-[#0F3A3C] dark:to-[#134B4E] transition-all duration-200 ease-out ${
              isBannerCompact ? 'px-4 py-2.5 space-y-2' : 'p-5 space-y-3.5'
            }`}
          >
            {isBannerCompact ? (
              /* Balanced 2-Row Compact Sticky Header (~105-120px) — Keeps All Call-Critical Context Visible */
              <>
                {/* Row 1: Identity + Key Pills + Full Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <h1 className="text-lg font-bold tracking-tight text-white truncate max-w-[260px]">
                      {currentLead.firmName}
                    </h1>
                    <button
                      type="button"
                      onClick={handleCopyPhone}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-mono font-semibold text-slate-900 shadow-xs hover:bg-slate-50 cursor-pointer"
                    >
                      <Phone className="size-3 text-emerald-600" />
                      {currentLead.phoneNormalized}
                      {copiedPhone ? (
                        <Check className="size-3 text-emerald-600" />
                      ) : (
                        <Copy className="size-3 text-slate-400" />
                      )}
                    </button>
                    <span className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-50">
                      {currentLead.leadCode}
                    </span>
                    <span className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-teal-50">
                      {formatLeadStageLabel(currentLead.stage)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-teal-50 tabular-nums">
                      <PhoneCall className="size-2.5 text-teal-200" />
                      Calls: {leadInteractionStats.callsMade}
                    </span>
                    {sla?.isSlaBreached && (
                      <span className="rounded-full bg-[#DC2626] px-2 py-0.5 text-[10px] font-semibold text-white shadow-xs">
                        SLA Breached
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditLeadOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white hover:bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-900 shadow-xs cursor-pointer"
                    >
                      <Edit3 className="size-3 text-amber-600" />
                      <span>Edit Lead</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/leads/proforma?leadId=${currentLead.id}`)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm cursor-pointer"
                    >
                      <FileSpreadsheet className="size-3.5" />
                      <span>Generate Proforma</span>
                      {currentCart.length > 0 && (
                        <span className="rounded-full bg-white text-[#1D4ED8] px-1.5 text-[9.5px] font-extrabold tabular-nums">
                          {currentCart.length}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleCallNow}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#10B981] hover:bg-[#059669] px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm cursor-pointer"
                    >
                      <PhoneCall className="size-3.5" />
                      Call Now
                    </button>
                    <button
                      type="button"
                      onClick={() => setConvertLead(currentLead)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/12 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <UserCheck className="size-3.5 text-emerald-300" />
                      <span>Convert</span>
                    </button>
                    <button
                      type="button"
                      title="Expand full 3-card banner"
                      onClick={() => setBannerForceExpanded(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-2 py-1.5 text-[10.5px] font-semibold text-teal-50 hover:bg-white/20 cursor-pointer"
                    >
                      <span>Expand</span>
                      <ChevronDown className="size-3.5" />
                    </button>
                  </div>
                </div>

                {/* Row 2: Call-Critical Context Strip + Compact Last Contact */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-teal-100/90 font-medium">
                      {formatBusinessProfileLabel(currentLead.businessProfile)} ·{' '}
                      {currentLead.district && currentLead.state
                        ? `${currentLead.district}, ${currentLead.state}`
                        : 'Location Pending'}
                    </span>
                    <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-2 py-0.5 font-semibold text-white tabular-nums">
                      Readiness: {currentLead.readinessScore}/100
                    </span>
                    <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-2 py-0.5 font-semibold text-white tabular-nums">
                      Est: {formatINR(currentLead.expectedFirstOrderValue)}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${
                        availability?.availabilityStatus === 'Locked'
                          ? 'border-red-400/70 bg-[#DC2626] text-white'
                          : availability?.availabilityStatus === 'Non-Monopoly Open'
                            ? 'border-sky-300/40 bg-sky-500/25 text-sky-100'
                            : 'border-emerald-300/40 bg-emerald-500/25 text-emerald-100'
                      }`}
                    >
                      {availability?.availabilityStatus === 'Locked'
                        ? 'Locked by Partner'
                        : availability?.availabilityStatus === 'Non-Monopoly Open'
                          ? 'Non-Monopoly Open'
                          : 'Vacant · Monopoly Available'}
                    </span>
                  </div>

                  {lastCallSummary && (
                    <div
                      title={lastCallSummary}
                      className="inline-flex max-w-full lg:max-w-[440px] items-center gap-1.5 rounded-md border border-[#F59E0B]/50 bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] text-[#78350F] shadow-xs min-w-0"
                    >
                      <Clock className="size-3 shrink-0 text-[#B45309]" />
                      <span className="truncate">
                        <strong>Last Contact:</strong> {lastCallSummary}
                      </span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Full Rich Executive Pine-Emerald Banner */
              <>
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-2 min-w-0 flex-1">
                    {/* Top Micro-Row */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 font-mono font-bold text-teal-50">
                        {currentLead.leadCode}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 font-bold text-teal-50">
                        Stage: {formatLeadStageLabel(currentLead.stage)}
                      </span>
                      {ageInfo && (
                        <>
                          <span className="rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 font-semibold text-teal-50">
                            Created: {ageInfo.formattedDate}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 font-bold tabular-nums ${
                              ageInfo.tone === 'rose'
                                ? 'border-red-400/70 bg-[#DC2626] text-white shadow-xs'
                                : ageInfo.tone === 'amber'
                                ? 'border-amber-300/40 bg-amber-400/20 text-amber-100'
                                : 'border-white/20 bg-white/10 text-teal-50'
                            }`}
                          >
                            {ageInfo.daysOld} {ageInfo.daysOld === 1 ? 'Day' : 'Days'} Old
                          </span>
                        </>
                      )}
                      <span
                        title={`${leadInteractionStats.totalInteractions} total interactions${
                          leadInteractionStats.lastDateLabel
                            ? ` · Last: ${leadInteractionStats.lastDateLabel}`
                            : ''
                        }`}
                        className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 font-bold text-teal-50 tabular-nums"
                      >
                        <PhoneCall className="size-3 text-teal-200" />
                        Calls Made: {leadInteractionStats.callsMade}
                        <span className="font-normal text-teal-100/80">
                          ({leadInteractionStats.totalInteractions} total
                          {leadInteractionStats.lastDateLabel ? ` · Last: ${leadInteractionStats.lastDateLabel}` : ''})
                        </span>
                      </span>
                      {availability && <TerritoryStatusPill availability={availability} showInquiryCount />}
                      {sla?.isSlaBreached && (
                        <span className="rounded-full bg-[#DC2626] px-2.5 py-0.5 font-semibold text-white shadow-xs">
                          SLA Breached · {sla.label}
                        </span>
                      )}
                    </div>

                    {/* Main Title Row */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                        {currentLead.firmName}
                      </h1>
                      <button
                        type="button"
                        onClick={handleCopyPhone}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-mono font-semibold text-slate-900 shadow-xs hover:bg-slate-50 cursor-pointer"
                      >
                        <Phone className="size-3 text-emerald-600" />
                        {currentLead.phoneNormalized}
                        {copiedPhone ? (
                          <Check className="size-3 text-emerald-600" />
                        ) : (
                          <Copy className="size-3 text-slate-400" />
                        )}
                      </button>
                    </div>

                    <p className="text-xs text-teal-100/90 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="font-semibold text-white">{currentLead.contactPerson}</span>
                      <span>·</span>
                      <span>{formatBusinessProfileLabel(currentLead.businessProfile)}</span>
                      <span>·</span>
                      <span>
                        {currentLead.district && currentLead.state
                          ? `${currentLead.district}, ${currentLead.state}`
                          : currentLead.rawLocationHint
                          ? `Location Pending (Clue: "${currentLead.rawLocationHint}")`
                          : 'Location Pending'}
                      </span>
                    </p>

                    <QuickConfirmLeadBar lead={currentLead} />

                    {/* Single-Line Last Contact Amber-Cream Strip */}
                    {lastCallSummary && (
                      <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[#F59E0B]/50 bg-[#FEF3C7] px-3 py-1 text-xs text-[#78350F] shadow-xs">
                        <Clock className="size-3.5 shrink-0 text-[#B45309]" />
                        <span className="truncate">
                          <strong>Last Contact:</strong> {lastCallSummary}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditLeadOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-900 shadow-xs cursor-pointer"
                    >
                      <Edit3 className="size-3.5 text-amber-600" />
                      <span>Edit Lead</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigate(`/leads/proforma?leadId=${currentLead.id}`)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] px-3.5 py-2 text-xs font-bold text-white shadow-sm cursor-pointer"
                    >
                      <FileSpreadsheet className="size-4" />
                      <span>Generate Proforma</span>
                      {currentCart.length > 0 && (
                        <span className="ml-0.5 rounded-full bg-white text-[#1D4ED8] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums">
                          {currentCart.length}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleCallNow}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#10B981] hover:bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white shadow-sm cursor-pointer"
                    >
                      <PhoneCall className="size-4" />
                      Call Now
                    </button>

                    <button
                      type="button"
                      onClick={() => setConvertLead(currentLead)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/12 hover:bg-white/20 px-3.5 py-2 text-xs font-bold text-white shadow-sm cursor-pointer"
                    >
                      <UserCheck className="size-4 text-emerald-300" />
                      Convert &amp; Onboard
                    </button>

                    {isBannerScrolled && (
                      <button
                        type="button"
                        title="Collapse to compact 2-row banner"
                        onClick={() => setBannerForceExpanded(false)}
                        className="inline-flex size-8 items-center justify-center rounded-xl border border-white/25 bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                      >
                        <ChevronDown className="size-4 rotate-180" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 3 Solid Pure-White Floating Metric Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  <div className="rounded-xl border border-white/60 bg-white px-3.5 py-2.5 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-800/85 dark:text-white">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Buyer Readiness &amp; License Gate
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                        {currentLead.readinessScore}/100
                      </span>
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 truncate">
                        {currentLead.licenseReadiness}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#10B981] dark:bg-emerald-400"
                        style={{ width: `${Math.min(100, currentLead.readinessScore)}%` }}
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/60 bg-white px-3.5 py-2.5 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-800/85 dark:text-white">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Est. 1st Order &amp; Segments
                    </p>
                    <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white font-mono">
                      {formatINR(currentLead.expectedFirstOrderValue)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                      {currentLead.interestedSegments.join(', ') || 'General Range'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-white/60 bg-white px-3.5 py-2.5 text-slate-900 shadow-sm flex items-center justify-between gap-2 dark:border-slate-700 dark:bg-slate-800/85 dark:text-white">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Partner Territory Status &amp; Consent
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={
                            availability?.availabilityStatus === 'Locked'
                              ? 'font-bold text-rose-700 dark:text-rose-300'
                              : availability?.availabilityStatus === 'Non-Monopoly Open'
                              ? 'font-semibold text-sky-700 dark:text-sky-300'
                              : 'font-semibold text-emerald-700 dark:text-emerald-300'
                          }
                        >
                          {availability?.availabilityStatus === 'Locked'
                            ? 'Locked by Active Partner'
                            : availability?.availabilityStatus === 'Non-Monopoly Open'
                            ? 'Non-Monopoly Open'
                            : 'Vacant · Monopoly Available'}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500">·</span>
                        <span
                          className={
                            isDndBlocked
                              ? 'text-rose-700 dark:text-rose-300 font-bold'
                              : 'text-emerald-700 dark:text-emerald-300 font-semibold'
                          }
                        >
                          {isDndBlocked ? 'Opted Out' : 'DPDP Opt-In'}
                        </span>
                      </div>
                      {(availability?.activeLeadCount ?? 0) > 0 && (
                        <p className="mt-0.5 text-[10px] text-indigo-700 dark:text-indigo-200/90">
                          {availability?.activeLeadCount} Active{' '}
                          {availability?.activeLeadCount === 1 ? 'Inquiry' : 'Inquiries'} in District (Non-blocking)
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isTogglingDnd}
                        onClick={() => void handleToggleDndOptOut()}
                        className="rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/20 cursor-pointer"
                      >
                        {isDndBlocked ? 'Restore Opt-In' : 'Mark Opt-Out'}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* 3. FOUR TABS PINNED DIRECTLY BENEATH HERO BANNER */}
          <div className="border-b border-border flex flex-wrap items-center gap-1">
            {mainTabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{t.label}</span>
                  {t.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        active
                          ? 'bg-primary/15 text-primary'
                          : 'bg-muted text-muted-foreground'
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

          {/* TAB 1: ACTIVITY & CALL LOG (DEFAULT TAB + LIVE SALT/STOCK QUICK-SEARCH) */}
          {activeTab === 'activity' && (
            <div className="space-y-4">
              {/* Live Salt & Product Initials Quick-Search Bar */}
              <SaltProductQuickSearch
                products={pitchCatalogProducts}
                cartIds={currentCartIds}
                onToggleProforma={(product) => toggleProformaCartSku(currentLead.id, product)}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left 65% (7 cols): Filterable Chronological Timeline (NO Sequence/Cadence Box) */}
              <div className="lg:col-span-7 card-base overflow-hidden">
                <div className="border-b border-border px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="size-4 text-primary" />
                    <h2 className="text-sm font-bold text-foreground">Account Activity</h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      ['all', 'Calls', 'Samples', 'Proformas', 'Approvals', 'Monopoly Locks'] as TimelineFilterId[]
                    ).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setTimelineFilter(f)}
                        className={`rounded-md px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                          timelineFilter === f
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {f === 'all' ? 'All Activity' : f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-border max-h-[600px] overflow-y-auto">
                  {leadActivitiesFiltered.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground">
                      No interactions matching &quot;{timelineFilter}&quot; recorded yet for {currentLead.firmName}.
                    </div>
                  ) : (
                    leadActivitiesFiltered.map((act) => (
                      <div key={act.id} className="px-4 py-3 flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-bold text-foreground">
                              {act.activityType}
                            </span>
                            {act.outcome && (
                              <span className="text-xs font-bold text-primary">{act.outcome}</span>
                            )}
                            {act.durationSeconds ? (
                              <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                                {formatDurationMmSs(act.durationSeconds)} talk-time
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-foreground leading-relaxed">{act.notes || act.outcome || 'Activity logged'}</p>
                          <p className="text-[11px] text-muted-foreground">By {act.performedBy}</p>
                        </div>

                        <span className="text-[11px] text-muted-foreground whitespace-nowrap shrink-0">
                          {new Date(act.createdAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Right 35% (5 cols): Streamlined Log Call & Next Action */}
              <div className="lg:col-span-5 card-base p-4 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div className="flex items-center gap-2">
                    <PhoneCall className="size-4 text-emerald-600 dark:text-emerald-400" />
                    <h2 className="text-sm font-bold text-foreground">Log Call &amp; Next Action</h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSampleModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                  >
                    <Truck className="size-3.5" />
                    Dispatch Sample
                  </button>
                </div>

                {/* Synced Stopwatch + Manual Mins/Secs */}
                <div className="rounded-xl border border-border bg-muted/35 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Talk-Time Stopwatch
                    </span>
                    <span className="font-mono text-sm font-extrabold text-foreground">
                      {formatDurationMmSs(callDurationSecs)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsTimerRunning((r) => !r)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                          isTimerRunning
                            ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {isTimerRunning ? <Pause className="size-3" /> : <Play className="size-3" />}
                        {isTimerRunning ? 'Pause' : 'Start'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsTimerRunning(false);
                          setCallDurationSecs(0);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-xs font-semibold cursor-pointer"
                      >
                        <RotateCcw className="size-3" />
                        Reset
                      </button>
                    </div>

                    <div className="flex items-center gap-1 text-[11px]">
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={Math.floor(callDurationSecs / 60)}
                        onChange={(e) => {
                          const mins = Math.max(0, Number(e.target.value) || 0);
                          setCallDurationSecs(mins * 60 + (callDurationSecs % 60));
                        }}
                        className="w-12 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono"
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
                        className="w-12 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono"
                      />
                      <span>s</span>
                    </div>
                  </div>
                </div>

                {/* Single Unified Call Outcome Grid (eliminates duplicate Pipeline Stage dropdown) */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Call Outcome &amp; Auto-Stage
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
                          className={`rounded-xl border p-2 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border bg-background hover:bg-muted/50 text-muted-foreground'
                          }`}
                        >
                          <p className="text-xs font-bold text-foreground leading-tight">
                            {opt.outcome}
                          </p>
                          <p className="text-[10px] font-semibold text-primary mt-0.5">
                            {opt.stageHint}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Highlighted Manual Stage Override Button */}
                  <div className="pt-1.5">
                    <button
                      type="button"
                      onClick={() => setOverrideStageOpen((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                        overrideStageOpen
                          ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                          : 'border-amber-500/50 bg-amber-50/90 text-amber-800 hover:bg-amber-100 dark:border-amber-400/50 dark:bg-amber-950/45 dark:text-amber-200 dark:hover:bg-amber-900/50'
                      }`}
                    >
                      <SlidersHorizontal className="size-3.5" />
                      <span>Override Stage Manually</span>
                      <ChevronDown
                        className={`size-3 transition-transform ${
                          overrideStageOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {overrideStageOpen && (
                      <select
                        value={manualStage}
                        onChange={(e) => setManualStage((e.target.value as LeadStage) || '')}
                        className="mt-2 w-full rounded-lg border border-indigo-400/60 bg-background px-2.5 py-2 text-xs font-semibold text-foreground"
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
                        Lost Reason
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

                {/* Next Follow-Up Quick Chips */}
                {effectiveNextStage !== 'Lost' && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Next Follow-Up
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyFollowupPresetHours(2)}
                        className="rounded-md border border-border bg-muted/50 px-2 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                      >
                        +2 Hours
                      </button>
                      <button
                        type="button"
                        onClick={() => applyFollowupPresetHours(null, true)}
                        className="rounded-md border border-border bg-muted/50 px-2 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                      >
                        Tomorrow 11 AM
                      </button>
                      <button
                        type="button"
                        onClick={() => applyFollowupPresetHours(72)}
                        className="rounded-md border border-border bg-muted/50 px-2 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
                      >
                        +3 Days
                      </button>
                    </div>
                    <input
                      type="datetime-local"
                      value={nextFollowup}
                      onChange={(e) => setNextFollowup(e.target.value)}
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                    />
                  </div>
                )}

                {/* Call Summary Notes + Voice Dictation */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Call Summary Notes
                    </label>
                    <button
                      type="button"
                      onClick={handleToggleDictation}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold cursor-pointer ${
                        isListening
                          ? 'bg-rose-600 text-white animate-pulse'
                          : 'border border-border bg-muted/50 text-foreground hover:bg-muted'
                      }`}
                    >
                      {isListening ? <MicOff className="size-3" /> : <Mic className="size-3" />}
                      {isListening ? 'Stop Voice' : 'Dictate Note'}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                    placeholder="Capture distributor feedback, demanded products, opening order budget..."
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs text-foreground"
                  />
                </div>

                {/* Primary CTAs */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isLoggingCall}
                    onClick={() => void handleLogCall(false)}
                    className="rounded-xl border border-border bg-background py-2.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer disabled:opacity-50"
                  >
                    Log Call
                  </button>
                  <button
                    type="button"
                    disabled={isLoggingCall}
                    onClick={() => void handleLogCall(true)}
                    className="rounded-xl bg-primary py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer disabled:opacity-50"
                  >
                    {isLoggingCall ? 'Saving...' : 'Log Call & Next Lead'}
                  </button>
                </div>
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
