import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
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
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Newspaper,
  Package,
  Pause,
  Phone,
  PhoneCall,
  PhoneOff,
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
  ArrowRightLeft,
  Sun,
  Swords,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { transcribeHinglishAudioViaGemini } from '../../utils/audioDictation';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useUserPermissions } from '../../hooks/useUserPermissions';
import { useToast } from '../../contexts/ToastContext';
import { useNotifications } from '../../components/notifications/GlobalNotificationCenter';
import {
  detectOutcomeNoteContradiction,
  formatBusinessProfileLabel,
  formatDurationMmSs,
  formatLeadStageLabel,
  getLeadAgeInfo,
  getMonopolyHoldStatus,
  getSlaStatus,
  LEAD_LOST_REASONS,
  LEAD_STAGES,
  matchProductsToProspectDemand,
  resolveSmartPipelineStage,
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
import {
  buildPartnerWhatsAppText,
  exportPartnerProformaXlsx,
  filterProformasByWorkspace,
} from '../../lib/partnerProforma';
import { computeEntityProformaMetrics } from '../../lib/callModeProformaHelpers';
import { getProformaTerritoryFromRecord } from '../../lib/proformaCommandHub';
import { canConvertProformaRecord } from '../../lib/proformaConversion';
import type {
  DeadReasonCategory,
  DeadReasonCode,
  Lead,
  LeadActivityType,
  LeadDeliveryStatus,
  LeadKitType,
  LeadLostReason,
  LeadProforma,
  LeadStage,
  PitchCatalogProduct,
  RateApprovalStatus,
} from '../../types';
import { ControlledDeadReasonPicker, InvalidNumberConfirmModal } from '../../components/leads/DeadReasonPicker';
import {
  buildBreakupWhatsAppMessage,
  computeConsecutiveUnansweredStreak,
  getDeadReasonMeta,
  isInvalidNumberDisposition,
} from '../../lib/superAdminIntelligenceEngine';
import { buildWhatsAppUrl } from '../../utils';
import { TerritoryStatusPill } from '../../components/leads/TerritoryStatusPill';
import { QuickConfirmLeadBar } from '../../components/leads/QuickConfirmLeadBar';
import { LeadDossierDrawer } from '../../components/leads/LeadDossierDrawer';
import {
  AIRemarkPolishButton,
  AIRemarkSuggestionCard,
  useAIRemarkPolish,
} from '../../components/common/AIRemarkPolisher';
import {
  computeBusinessHoursFollowupDate,
  emitScheduleUpdated,
  FollowUpDateTimePicker,
  formatCallbackIst,
  localDateTimeToIso,
  smartDefaultTimeForDate,
} from '../../components/common/FollowUpDateTimePicker';
import { updateLeadFollowupMeta } from '../../services/leadsApi';
import { closeSupersededCallbackTasks, createSmartTask } from '../../services/smartTasksApi';
import {
  clearCallDetourContext,
  countNearbyScheduledCallbacks,
  emitActiveCallEntity,
  emitCallActiveState,
  readCallDetourContext,
} from '../../lib/smartNotificationEngine';
import {
  checkRemarkQuality,
  getIstDateKey,
  logCrmActivity,
} from '../../services/activityLogger';
import { LiveSelfScorecardPill } from '../../components/call-mode/LiveSelfScorecardPill';
import type { PolishOutcomeHint } from '../../utils/localRemarkCleaner';
import { LeadToPartnerOnboardingModal } from '../../components/proforma/LeadToPartnerOnboardingModal';
import {
  CallModeProformasPanel,
  PendingProformaCalloutBar,
} from '../../components/proforma/CallModeProformasPanel';
import {
  ProformaAlterationModal,
  type AcquisitionLeadAdvanceStage,
  type ProformaAlterationSubPane,
} from '../../components/proforma/ProformaAlterationModal';
import { EditLeadModal } from '../../components/leads/EditLeadModal';
import { SaltProductQuickSearch } from '../../components/leads/SaltProductQuickSearch';
import { MarginSimulatorModal } from '../../components/leads/MarginSimulatorModal';
import { RequestRateApprovalModal } from '../../components/leads/RequestRateApprovalModal';
import {
  CallModeBattlecardsPanel,
  QuickCollateralDrawer,
} from '../../components/leads/CallModeBattlecardsAndVaultDrawer';
import { TransferLeadsModal } from '../../components/leads/TransferLeadsModal';
import { ReactivateDeadLeadModal } from '../../components/leads/ReactivateDeadLeadModal';
import { canActorTransferLead } from '../../lib/leadTransferEngine';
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
  const { userSettings, isDemoMode } = useApp();
  const { userDisplayName, user, enterpriseRole, selectWorkspace } = useAuth();
  const { isSuperAdmin: isOwnerSuperAdmin, hasAuthority } = useUserPermissions();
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
    logLeadWhatsApp,
    markLeadInvalidNumberDead,
    reserveLeadMonopoly,
    releaseLeadMonopoly,
    dispatchSampleKit,
    toggleLeadDndOptOut,
    onboardLeadAndConvertProforma,
    cancelLeadProforma,
    markLeadProformaConverted,
    updateLeadProformaStatus,
    purgeLeadProforma,
    recordAcquisitionProformaActivity,
    updateLeadStage,
    refreshLeads,
  } = useLeads();
  const { addToast } = useToast();
  const { openSmartTaskModal, refreshSmartTasks, upcomingCallbacks } = useNotifications();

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

  // Tab 1 (Overview & Pitch) State
  const [newMoleculeInput, setNewMoleculeInput] = useState('');
  const [editingDemandNotes, setEditingDemandNotes] = useState(false);
  const [demandNotesDraft, setDemandNotesDraft] = useState('');
  const [productSubTab, setProductSubTab] = useState<ProductSubTabId>('company_top');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [copiedPhone, setCopiedPhone] = useState(false);

  // Tab 2 (Activity & Call Log) State
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilterId>('all');
  const [selectedOutcomeIdx, setSelectedOutcomeIdx] = useState<number | null>(null);
  const [overrideStageOpen, setOverrideStageOpen] = useState(false);
  const [manualStage, setManualStage] = useState<LeadStage | ''>('');
  const [lostReason, setLostReason] = useState<string>(LEAD_LOST_REASONS[0]);
  const [deadReasonCode, setDeadReasonCode] = useState<DeadReasonCode>('price_rate_high');
  const [deadReasonCategory, setDeadReasonCategory] = useState<DeadReasonCategory>('commercial_loss');
  const [deadNote, setDeadNote] = useState('');
  const [invalidNumberConfirmOpen, setInvalidNumberConfirmOpen] = useState(false);
  const [invalidNumberBusy, setInvalidNumberBusy] = useState(false);
  const [nextFollowup, setNextFollowup] = useState('');
  const [scheduleCallback, setScheduleCallback] = useState(false);
  const [callNotes, setCallNotes] = useState('');
  const [notesQualityError, setNotesQualityError] = useState<string | null>(null);
  const [isLoggingCall, setIsLoggingCall] = useState(false);
  const cardOpenedAtRef = useRef<number>(Date.now());
  const usedAiPolishRef = useRef<boolean>(false);
  const [isTogglingHold, setIsTogglingHold] = useState(false);
  const [isTogglingDnd, setIsTogglingDnd] = useState(false);

  // Voice-to-Text Dictation (Web Speech + Gemini Hinglish Audio fallback)
  const [isListening, setIsListening] = useState(false);
  const [isGeminiMicActive, setIsGeminiMicActive] = useState(false);
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [voiceTriggerKey, setVoiceTriggerKey] = useState(0);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const notesPolish = useAIRemarkPolish({
    value: callNotes,
    onApply: (nextText) => {
      usedAiPolishRef.current = true;
      setCallNotes(nextText);
      setNotesQualityError(null);
    },
    workspace: 'leads_acquisition',
    voiceTriggerKey,
    autoSuggestDefault: true,
  });

  const handleApplyLeadOutcomeHint = (hint: Exclude<PolishOutcomeHint, null>) => {
    const idxMap: Record<string, number> = {
      'High Interest': 0,
      'Quote Sent': 1,
      'Order Taken': 3,
      'Payment Promised': 1,
      'Sample Requested': 2,
      'DL Under Process': 4,
      'No Answer': 5,
    };
    const nextIdx = idxMap[hint];
    if (nextIdx !== undefined && UNIFIED_CALL_OUTCOMES[nextIdx]) {
      handleSelectOutcome(nextIdx);
      const outcome = UNIFIED_CALL_OUTCOMES[nextIdx];
      addToast(`Outcome selected: ${outcome.shortLabel}`, 'info');
    }
  };

  // Modals / Drawers
  const [usesModalBrand, setUsesModalBrand] = useState<{ brand: string; uses: string[] } | null>(null);
  const [dossierLeadId, setDossierLeadId] = useState<string | null>(null);
  const [editLeadOpen, setEditLeadOpen] = useState(false);
  const [onboardState, setOnboardState] = useState<{
    lead: Lead;
    initialProforma: LeadProforma | null;
  } | null>(null);
  const [alterationState, setAlterationState] = useState<{
    proforma: LeadProforma;
    subPane: ProformaAlterationSubPane;
  } | null>(null);
  const [sampleModalOpen, setSampleModalOpen] = useState(false);
  const [marginModalOpen, setMarginModalOpen] = useState(false);
  const [collateralDrawerOpen, setCollateralDrawerOpen] = useState(false);
  const [battlecardsDrawerOpen, setBattlecardsDrawerOpen] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [reactivateModalOpen, setReactivateModalOpen] = useState(false);

  const transferActor = useMemo(
    () => ({
      email: user?.email,
      displayName: userDisplayName,
      isSuperAdmin: isSuperAdmin || isOwnerSuperAdmin,
      enterpriseRole,
      canReassignOwn: hasAuthority('can_reassign_leads'),
      canTransferTeam: hasAuthority('can_transfer_team_leads'),
    }),
    [user?.email, userDisplayName, isSuperAdmin, isOwnerSuperAdmin, enterpriseRole, hasAuthority],
  );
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

  const acquisitionProformas = useMemo(
    () => filterProformasByWorkspace(leadProformas, 'acquisition'),
    [leadProformas],
  );

  // Strict zero-action / zero-remark touched IDs across ALL 5 interaction tables
  const touchedLeadIds = useMemo(
    () =>
      buildTouchedLeadIds({
        leads: activeLeads,
        leadActivities,
        leadProformas: acquisitionProformas,
        sampleDispatches,
        rateApprovals,
      }),
    [activeLeads, leadActivities, acquisitionProformas, sampleDispatches, rateApprovals],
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
  const directPinnedLead = useMemo(
    () => (pinnedLeadId ? leads.find((l) => l.id === pinnedLeadId) || null : null),
    [pinnedLeadId, leads],
  );
  const pinnedMissingFromQueue = Boolean(
    pinnedLeadId &&
      directPinnedLead &&
      !activeQueue.some((l) => l.id === pinnedLeadId),
  );
  const isDeadReadOnlyMode = Boolean(
    directPinnedLead &&
      directPinnedLead.stage === 'Lost' &&
      !activeQueue.some((l) => l.id === directPinnedLead.id),
  );
  const safeIndex = useMemo(() => {
    if (pinnedLeadId) {
      const idx = activeQueue.findIndex((l) => l.id === pinnedLeadId);
      if (idx >= 0) return idx;
    }
    return activeQueue.length > 0 ? Math.min(cursor, activeQueue.length - 1) : 0;
  }, [activeQueue, cursor, pinnedLeadId]);

  // Never silently fall back to cursor (wrong lead!) when opened via direct leadId / detour
  const currentLead = isDeadReadOnlyMode || pinnedMissingFromQueue
    ? directPinnedLead
    : activeQueue[safeIndex] || null;
  const activeDetour = useMemo(() => {
    const ctx = readCallDetourContext();
    if (!ctx || ctx.targetEntityType !== 'lead') return null;
    if (!currentLead || ctx.targetEntityId !== currentLead.id) return null;
    return ctx;
  }, [currentLead?.id, pinnedLeadId]);
  const currentTransferPerm = useMemo(
    () =>
      currentLead
        ? canActorTransferLead(currentLead, transferActor)
        : { allowed: false },
    [currentLead, transferActor],
  );

  // Reset per-lead drafts when lead changes (deliberately start with NO outcome pre-selected!)
  useEffect(() => {
    if (!currentLead) return;
    setDemandNotesDraft(currentLead.demandNotes || '');
    setEditingDemandNotes(false);
    setSelectedOutcomeIdx(null);
    setOverrideStageOpen(false);
    setManualStage('');
    setLostReason('Price / Margin Mismatch');
    setDeadReasonCode('price_rate_high');
    setDeadReasonCategory('commercial_loss');
    setDeadNote('');
    setInvalidNumberConfirmOpen(false);
    setCallNotes('');
    setNotesQualityError(null);
    cardOpenedAtRef.current = Date.now();
    usedAiPolishRef.current = false;
    setIsTimerRunning(false);
    setCallDurationSecs(0);
    const tomorrow = computeBusinessHoursFollowupDate(24);
    tomorrow.setHours(11, 0, 0, 0);
    setNextFollowup(toLocalDatetimeInputValue(tomorrow));
    // Explicit opt-in so routine calls never silently flood Tomorrow 11:00 AM with 30+ alarms!
    setScheduleCallback(false);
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

  // Broadcast active lead & live call timer state to GlobalNotificationCenter
  useEffect(() => {
    emitActiveCallEntity({
      entityType: currentLead ? 'lead' : null,
      entityId: currentLead?.id || null,
      entityName: currentLead?.firmName || null,
      queueKey: queueFilter,
      index: safeIndex,
    });
    return () => {
      emitActiveCallEntity({ entityType: null, entityId: null });
    };
  }, [currentLead?.id, currentLead?.firmName, queueFilter, safeIndex]);

  useEffect(() => {
    emitCallActiveState(isTimerRunning);
    return () => {
      emitCallActiveState(false);
    };
  }, [isTimerRunning]);

  // Persist current lead checkpoint strictly under the active queueKey
  // NEVER overwrite saved checkpoint while on a reminder detour!
  useEffect(() => {
    if (!currentLead || !sessionHydratedRef.current) return;
    if (activeDetour || pinnedMissingFromQueue) return;
    recordPosition({
      entityId: currentLead.id,
      entityName: currentLead.firmName,
      index: safeIndex,
      queueKey: queueFilter,
      activeFilters: { queueFilter },
    });
  }, [currentLead?.id, safeIndex, queueFilter, recordPosition, activeDetour, pinnedMissingFromQueue]);

  // Lead-scoped derived data
  const availability = useMemo(
    () => (currentLead ? getDistrictAvailability(currentLead.state, currentLead.district) : null),
    [currentLead, getDistrictAvailability],
  );

  const sla = currentLead ? getSlaStatus(currentLead) : null;
  const ageInfo = currentLead ? getLeadAgeInfo(currentLead.createdAt) : null;
  const selectedOutcome =
    selectedOutcomeIdx !== null ? UNIFIED_CALL_OUTCOMES[selectedOutcomeIdx] || null : null;
  const stageResolution = useMemo(() => {
    if (!currentLead) {
      return {
        effectiveStage: undefined as LeadStage | undefined,
        isLockedTerminal: false,
        blockedInvalidAdvance: false,
        source: 'none' as const,
      };
    }
    return resolveSmartPipelineStage({
      currentStage: currentLead.stage,
      selectedOutcomeIdx,
      manualStage: overrideStageOpen ? manualStage : '',
    });
  }, [currentLead, selectedOutcomeIdx, overrideStageOpen, manualStage]);
  const effectiveNextStage = stageResolution.effectiveStage;
  const noteContradiction = useMemo(
    () => detectOutcomeNoteContradiction(selectedOutcome, callNotes),
    [selectedOutcome, callNotes],
  );

  const currentLeadStreak = useMemo(() => {
    if (!currentLead) return { streak: 0, isFlagged: false, lastConnectedAt: null };
    return computeConsecutiveUnansweredStreak(
      leadActivities.filter((a) => a.leadId === currentLead.id),
      7,
    );
  }, [currentLead, leadActivities]);

  const leadInteractionStats = useMemo(() => {
    if (!currentLead) {
      return { callsMade: 0, totalInteractions: 0, lastDateLabel: null as string | null };
    }
    const acts = leadActivities.filter((a) => a.leadId === currentLead.id);
    const proformasForLead = acquisitionProformas.filter((p) => p.leadId === currentLead.id);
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
  }, [currentLead, leadActivities, acquisitionProformas]);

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
        ? acquisitionProformas
            .filter((p) => p.leadId === currentLead.id)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        : [],
    [acquisitionProformas, currentLead],
  );

  const leadProformaMetrics = useMemo(
    () => computeEntityProformaMetrics(leadSavedProformas),
    [leadSavedProformas],
  );

  const handleDownloadLeadProformaPdf = useCallback(
    (pf: LeadProforma) => {
      const opened = openProformaPrintWindow({
        proforma: pf,
        company,
        isPendingApprovalWatermark:
          pf.status === 'Pending Approval' || pf.items.some((it) => it.requiresApproval),
        generatedBy: execName,
        generatedByEmail: user?.email || '',
        generatedByRole: enterpriseRole || 'executive',
      });
      if (!opened) {
        addToast('Popup blocked — allow popups for this site to download PDF.', 'error');
      }
    },
    [company, execName, user?.email, enterpriseRole, addToast],
  );

  const handleModifyLeadProforma = useCallback(
    (pf: LeadProforma) => {
      setAlterationState(null);
      navigate(`/leads/proforma?leadId=${pf.leadId || currentLead?.id || ''}&proformaId=${pf.id}`);
    },
    [navigate, currentLead?.id],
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
    const nextParams: Record<string, string> = { queue: queueFilter, leadId: nextTarget.id };
    if (queueFilter === 'new_uncalled' && newWindow !== 'all') {
      nextParams.window = newWindow;
    }
    setSearchParams(nextParams, { replace: true });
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

  const handleToggleGeminiMic = async () => {
    if (isTranscribingAudio) return;
    if (isGeminiMicActive && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsGeminiMicActive(false);
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      addToast('Audio recording is unavailable in this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      audioChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        audioStreamRef.current?.getTracks().forEach((t) => t.stop());
        audioStreamRef.current = null;
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        audioChunksRef.current = [];
        if (blob.size < 400) return;
        setIsTranscribingAudio(true);
        try {
          const transcript = await transcribeHinglishAudioViaGemini(blob);
          if (transcript) {
            setCallNotes((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
            setVoiceTriggerKey((k) => k + 1);
            addToast('Hinglish audio transcribed cleanly.', 'success');
          } else {
            addToast('No speech detected in audio clip.', 'info');
          }
        } catch (err: any) {
          addToast(err?.message || 'Audio transcription failed.', 'error');
        } finally {
          setIsTranscribingAudio(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsGeminiMicActive(true);
      addToast('Recording Hinglish voice note... click Stop when finished.', 'info');
    } catch (err: any) {
      setIsGeminiMicActive(false);
      addToast(err?.message || 'Microphone access denied.', 'error');
    }
  };

  const handleToggleDictation = () => {
    if (!speechSupported) {
      void handleToggleGeminiMic();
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
          setVoiceTriggerKey((k) => k + 1);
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
    if (tomorrowElevenAm) {
      const dt = new Date();
      dt.setDate(dt.getDate() + 1);
      dt.setHours(11, 0, 0, 0);
      setNextFollowup(toLocalDatetimeInputValue(dt));
      return;
    }
    if (hoursFromNow !== null) {
      const safeDt = computeBusinessHoursFollowupDate(hoursFromNow);
      setNextFollowup(toLocalDatetimeInputValue(safeDt));
    }
  };

  const handleSelectOutcome = (idx: number) => {
    const opt = UNIFIED_CALL_OUTCOMES[idx];
    if (!opt) return;
    setSelectedOutcomeIdx(idx);
    if (opt.isTerminal) {
      setOverrideStageOpen(false);
      setManualStage('');
      if (isInvalidNumberDisposition('', callNotes)) {
        const spec = getDeadReasonMeta('invalid_wrong_number');
        setDeadReasonCode(spec.code);
        setDeadReasonCategory(spec.category);
        setLostReason(spec.legacyLostReason);
        if (currentLead) setInvalidNumberConfirmOpen(true);
      } else if ((currentLead?.callAttempts || 0) >= 6 || currentLeadStreak.streak >= 7) {
        const spec = getDeadReasonMeta('unresponsive_7x');
        setDeadReasonCode(spec.code);
        setDeadReasonCategory(spec.category);
        setLostReason(spec.legacyLostReason);
      }
    } else if (!opt.isConnected && overrideStageOpen && manualStage) {
      // Clear forward stages automatically when picking an unconnected disposition
      if (
        manualStage === 'Price List / Sample Kit Sent' ||
        manualStage === 'Pitching & Negotiation' ||
        manualStage === 'Monopoly Reserved'
      ) {
        setManualStage('');
      }
    }
    if (opt.defaultFollowupHours !== null) {
      applyFollowupPresetHours(opt.defaultFollowupHours);
      setScheduleCallback(true);
    } else {
      setScheduleCallback(false);
    }
    setNotesQualityError(null);
  };

  // Keyboard shortcuts [1]-[7] on Activity tab to pick call outcomes in <1s
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'activity' || isDeadReadOnlyMode || currentLead?.stage === 'Lost') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        editLeadOpen ||
        onboardState ||
        sampleModalOpen ||
        marginModalOpen ||
        collateralDrawerOpen ||
        battlecardsDrawerOpen ||
        approvalModalOpen ||
        dossierLeadId
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= UNIFIED_CALL_OUTCOMES.length) {
        e.preventDefault();
        handleSelectOutcome(num - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleLogCall = async (
    advanceAfterSave: boolean,
    postAction: 'proforma' | 'onboard' | null = null,
  ) => {
    if (!currentLead || isLoggingCall || currentLead.stage === 'Lost') return;
    if (!selectedOutcome) {
      addToast('Select a Call Outcome (1–7) before saving this call.', 'error');
      return;
    }

    // Phase 10: Smart Remark Quality Guard (Connected outcomes only; No Answer/Busy/Wrong Number stay 1-click fast!)
    const quality = checkRemarkQuality(selectedOutcome.outcome, callNotes);
    if (!quality.ok) {
      setNotesQualityError(quality.reason || 'Please enter a short meaningful note.');
      return;
    }
    setNotesQualityError(null);
    setIsLoggingCall(true);
    const savedLead = currentLead;
    const prevStage = currentLead.stage;
    const dwellSecs = Math.max(0, Math.round((Date.now() - cardOpenedAtRef.current) / 1000));
    try {
      const spec = getDeadReasonMeta(deadReasonCode, deadReasonCategory);
      const finalLostLabel =
        effectiveNextStage === 'Lost' ? (spec.legacyLostReason as LeadLostReason) : undefined;
      const lostSuffix =
        effectiveNextStage === 'Lost'
          ? ` [Dead: ${spec.label}${deadNote.trim() ? ` — ${deadNote.trim()}` : ''}]`
          : '';
      const composedSummary = `${callNotes.trim() || (effectiveNextStage === 'Lost' ? spec.label : selectedOutcome.outcome)}${lostSuffix}`;
      const followIso =
        effectiveNextStage === 'Lost' || !scheduleCallback
          ? null
          : nextFollowup
            ? localDateTimeToIso(nextFollowup) || null
            : null;

      await logLeadCall({
        leadId: currentLead.id,
        outcome: selectedOutcome.outcome,
        notes: composedSummary,
        nextFollowupAt: followIso,
        nextStage: effectiveNextStage,
        durationSeconds: callDurationSecs,
        isConnected: selectedOutcome.isConnected,
        ...(effectiveNextStage === 'Lost'
          ? {
              lostReason: finalLostLabel,
              deadReasonCategory,
              deadReasonCode,
              deadNote: deadNote.trim() || null,
            }
          : {}),
      });

      const senderName = userDisplayName || user?.email?.split('@')[0] || 'Team';
      // Always close prior open Scheduled Callback tasks so saving never leaves zombie duplicate alarms
      await closeSupersededCallbackTasks({
        entityType: 'lead',
        entityId: currentLead.id,
        completedByUserId: user?.id || null,
        completedByName: senderName,
        reason: `Completed / superseded by call log (${selectedOutcome.shortLabel})`,
      });

      if (followIso) {
        void updateLeadFollowupMeta(currentLead.id, {
          nextFollowupAt: followIso,
          ownerId: user?.id || null,
          note: composedSummary.slice(0, 300),
        });
        void createSmartTask({
          title: `Scheduled Callback: ${currentLead.firmName}`,
          description: composedSummary,
          priority: selectedOutcome.isConnected ? 'Medium' : 'High',
          category: 'Scheduled Callback',
          workspace: 'leads_acquisition',
          dueDateIso: followIso,
          assignedToUserId: user?.id || null,
          assignedToName: senderName,
          assignedToRole: 'Executive',
          createdByUserId: user?.id || null,
          createdByName: senderName,
          leadId: currentLead.id,
          entityName: currentLead.firmName,
        })
          .then(() => refreshSmartTasks())
          .catch(() => {
            // Non-blocking task sync
          });
        emitScheduleUpdated();
      } else if (effectiveNextStage !== 'Lost') {
        void updateLeadFollowupMeta(currentLead.id, {
          nextFollowupAt: null,
          ownerId: null,
          note: null,
        });
        emitScheduleUpdated();
      }

      // Silent Phase 10 immutable telemetry event
      const senderLabel = userDisplayName || user?.email?.split('@')[0] || 'Executive';
      void logCrmActivity({
        userId: user?.id || null,
        userEmail: user?.email || null,
        userName: senderLabel,
        workspace: 'leads_acquisition',
        actionType: prevStage !== effectiveNextStage ? 'lead_stage_changed' : 'call_logged',
        entityType: 'lead',
        entityId: currentLead.id,
        entityName: currentLead.firmName,
        districtState: [currentLead.district, currentLead.state].filter(Boolean).join(', ') || null,
        outcome: selectedOutcome.outcome,
        summaryText: composedSummary,
        metadata: {
          dwell_seconds: dwellSecs,
          is_connected: selectedOutcome.isConnected,
          used_ai_polish: usedAiPolishRef.current,
          remark_length: callNotes.trim().length,
          from_stage: prevStage,
          to_stage: effectiveNextStage,
          ...(followIso ? { scheduled_for: followIso } : {}),
        },
      });
      cardOpenedAtRef.current = Date.now();
      usedAiPolishRef.current = false;

      setIsTimerRunning(false);
      setCallDurationSecs(0);
      if (activeDetour && !postAction) {
        const returnLabel = activeDetour.returnLabel;
        const returnUrl = activeDetour.returnUrl;
        clearCallDetourContext();
        addToast(
          followIso
            ? `Saved "${selectedOutcome.shortLabel}" · Alarm ${formatCallbackIst(followIso)} · Back to ${returnLabel}`
            : `Saved "${selectedOutcome.shortLabel}" · Back to ${returnLabel}`,
          'success',
        );
        navigate(returnUrl);
        return;
      }
      markCalled({
        entityId: currentLead.id,
        entityName: currentLead.firmName,
        index: safeIndex,
        queueKey: queueFilter,
        activeFilters: { queueFilter },
      });
      addToast(
        followIso
          ? `Logged "${selectedOutcome.shortLabel}" · Alarm set for ${formatCallbackIst(followIso)}`
          : `Logged "${selectedOutcome.shortLabel}" for ${savedLead.firmName}`,
        'success',
      );
      if (postAction === 'proforma') {
        navigate(`/leads/proforma?leadId=${savedLead.id}`);
      } else if (postAction === 'onboard') {
        const newestConvertible =
          leadSavedProformas.find((pf) => canConvertProformaRecord(pf)) || null;
        setOnboardState({ lead: savedLead, initialProforma: newestConvertible });
      } else if (queueFilter === 'new_uncalled') {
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

  const handleConfirmInvalidNumberDead = async () => {
    if (!currentLead || invalidNumberBusy) return;
    setInvalidNumberBusy(true);
    const savedLead = currentLead;
    try {
      await markLeadInvalidNumberDead({
        leadId: savedLead.id,
        notes: callNotes.trim() || 'Invalid / Wrong Number verified on call',
        durationSeconds: callDurationSecs,
      });
      setInvalidNumberConfirmOpen(false);
      setIsTimerRunning(false);
      setCallDurationSecs(0);
      void closeSupersededCallbackTasks({
        entityType: 'lead',
        entityId: savedLead.id,
        completedByUserId: user?.id || null,
        completedByName: execName,
        reason: 'Lead marked Dead (Invalid / Wrong Number)',
      });
      if (activeDetour) {
        const returnLabel = activeDetour.returnLabel;
        const returnUrl = activeDetour.returnUrl;
        clearCallDetourContext();
        addToast(`Marked ${savedLead.firmName} Dead · Back to ${returnLabel}`, 'success');
        navigate(returnUrl);
        return;
      }
      markCalled({
        entityId: savedLead.id,
        entityName: savedLead.firmName,
        index: safeIndex,
        queueKey: queueFilter,
        activeFilters: { queueFilter },
      });
      addToast(`Marked ${savedLead.firmName} Dead → Contact Issue (Invalid / Wrong Number)`, 'success');
      if (autoAdvance && safeIndex < activeQueue.length - 1) {
        stepLead(1);
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to mark lead Dead.', 'error');
    } finally {
      setInvalidNumberBusy(false);
    }
  };

  const handleSendBreakupWhatsApp = async () => {
    if (!currentLead) return;
    const msg = buildBreakupWhatsAppMessage({
      firmName: currentLead.firmName,
      contactPerson: currentLead.contactPerson,
      district: currentLead.district,
      state: currentLead.state,
    });
    const url = buildWhatsAppUrl(currentLead.whatsappNumber || currentLead.phoneNormalized, msg);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
    await logLeadWhatsApp({
      leadId: currentLead.id,
      templateName: '8th-Touch Breakup Message',
      renderedBody: msg,
      activityType: 'WhatsApp Pitch',
      outcome: 'Breakup Message Sent (7x Streak)',
    });
    addToast(`Breakup WhatsApp opened & logged for ${currentLead.firmName}`, 'success');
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

  const mainTabs: { id: CallModeTabId; label: string; badge?: number; pendingCount?: number }[] = [
    { id: 'activity', label: 'Activity & call log', badge: leadActivitiesFiltered.length || undefined },
    { id: 'overview', label: 'Overview & pitch', badge: currentCart.length || undefined },
    { id: 'territory', label: 'Territory context' },
    {
      id: 'proformas',
      label: 'Proforma invoices & approvals',
      badge: leadSavedProformas.length + leadApprovalHistory.length || undefined,
      pendingCount: leadProformaMetrics.openCount || undefined,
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
      {activeDetour && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-[#FEF3C7] dark:bg-amber-950/45 px-3.5 py-2 text-[11.5px] font-medium text-[#78350F] dark:text-amber-200 shadow-xs">
          <span className="truncate">
            <strong>Callback Detour:</strong> Saving this call log will automatically return you to{' '}
            <strong>{activeDetour.returnLabel}</strong> (your queue position is protected).
          </span>
          <button
            type="button"
            onClick={() => {
              const ctx = readCallDetourContext();
              clearCallDetourContext();
              if (ctx?.returnUrl) navigate(ctx.returnUrl);
            }}
            className="shrink-0 rounded-md border border-amber-400/80 dark:border-amber-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-[#78350F] dark:text-amber-200 hover:bg-amber-50 cursor-pointer whitespace-nowrap"
          >
            ← Return Now
          </button>
        </div>
      )}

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

        {/* Right: Self-Scorecard Pill + Active Lock Chip + Freshness Window + Skip/Reset + Pitch Tools + Stepper */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {(() => {
            const todayKey = getIstDateKey();
            const myNameLower = execName.trim().toLowerCase();
            const myTodayActs = leadActivities.filter((a) => {
              if (getIstDateKey(a.createdAt) !== todayKey) return false;
              const actor = (a.performedBy || '').trim().toLowerCase();
              return !actor || actor.includes(myNameLower) || myNameLower.includes(actor);
            });
            const todayCalls = myTodayActs.filter((a) => a.activityType === 'Call');
            const todayConn = todayCalls.filter((a) => a.isConnected).length;
            const todayQuotes = myTodayActs.filter(
              (a) => a.activityType === 'Price List Shared' || a.activityType === 'Proforma Generated',
            ).length;
            const schedDueNow = queues.scheduled.filter((l) => {
              if (!l.nextFollowupAt) return false;
              return getIstDateKey(l.nextFollowupAt) <= todayKey;
            }).length;
            return (
              <LiveSelfScorecardPill
                callsToday={todayCalls.length}
                connectedToday={todayConn}
                quotesToday={todayQuotes}
                scheduledClearedToday={todayCalls.length > 0 ? Math.min(todayCalls.length, 20) : 0}
                scheduledDueToday={schedDueNow}
                onFocusScheduled={() => handleQueueTabClick('scheduled')}
              />
            );
          })()}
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
          {/* 2. STICKY CORPORATE SLATE-NAVY LEAD COMMAND BANNER (Fixed Balanced Height — Zero Scroll Blink) */}
          <div className="sticky top-0 z-30 -mx-3 px-3 md:-mx-5 md:px-5 pt-0.5 pb-0 bg-background/95 backdrop-blur-sm space-y-1.5">
          <section
            aria-label="Active lead command console"
            className="rounded-2xl border border-[#2C476B] bg-gradient-to-r from-[#162338] via-[#1B2F4A] to-[#1E3A5F] text-white shadow-md overflow-hidden"
          >
            <div className="px-4 py-2.5 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-3 space-y-1.5">
              {/* Top Row: Monogram + Identity Left, Executive Actions Right */}
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-xs font-bold text-sky-200 tracking-wide">
                    {getFirmInitials(currentLead.firmName)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <h1 className="text-lg xl:text-xl font-semibold tracking-tight text-white truncate max-w-full">
                        {currentLead.firmName}
                      </h1>
                      <button
                        type="button"
                        onClick={handleCopyPhone}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-0.5 text-xs font-mono font-semibold text-[#0F1E33] shadow-xs hover:bg-slate-100 cursor-pointer"
                      >
                        <Phone className="size-3 text-[#059669]" />
                        {currentLead.phoneNormalized}
                        {copiedPhone ? (
                          <Check className="size-3 text-[#059669]" />
                        ) : (
                          <Copy className="size-3 text-slate-400" />
                        )}
                      </button>
                      {sla?.isSlaBreached && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-semibold text-rose-100">
                          <span className="size-1.5 rounded-full bg-rose-400" />
                          SLA breached
                        </span>
                      )}
                      {currentLead.transferredFrom && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-sky-400/40 bg-sky-500/20 px-2 py-0.5 text-[10.5px] font-semibold text-sky-100">
                          <ArrowRightLeft className="size-3" />
                          From {currentLead.transferredFrom}
                        </span>
                      )}
                      {currentLead.stage === 'Lost' && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/60 bg-rose-500/30 px-2 py-0.5 text-[10.5px] font-bold text-rose-100">
                          <Lock className="size-3" />
                          Dead Vault · Excluded from Calling Loop
                        </span>
                      )}
                      {currentLeadStreak.streak >= 3 && currentLead.stage !== 'Converted' && currentLead.stage !== 'Lost' && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                            currentLeadStreak.streak >= 7
                              ? 'border-rose-400/60 bg-rose-500/25 text-rose-100'
                              : 'border-amber-400/60 bg-amber-500/20 text-amber-100'
                          }`}
                          title="Consecutive unanswered call streak (resets on any connected call; Invalid Number excluded)"
                        >
                          {currentLeadStreak.streak >= 7
                            ? `${currentLeadStreak.streak}× Unresponsive`
                            : `${currentLeadStreak.streak}× Missed`}
                          {currentLeadStreak.streak >= 7 && (
                            <button
                              type="button"
                              onClick={() => void handleSendBreakupWhatsApp()}
                              className="inline-flex items-center gap-1 rounded bg-white/90 hover:bg-white px-1.5 py-0.5 text-[9.5px] font-bold text-rose-800 cursor-pointer"
                            >
                              <MessageSquare className="size-2.5" />
                              Breakup WA
                            </button>
                          )}
                        </span>
                      )}
                    </div>

                    {/* Clean Single-Line Metadata */}
                    <p className="text-[11.5px] text-slate-300 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                      <span className="font-mono text-slate-200">{currentLead.leadCode}</span>
                      <span className="text-white/25">·</span>
                      <span className="text-white/95 font-medium">{currentLead.contactPerson}</span>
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
                      <span className="inline-flex items-center gap-1 text-white font-medium">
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
                  </div>
                </div>

                {/* Executive Action Buttons */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleCallNow}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer ${
                      isTimerRunning
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-[#059669] hover:bg-[#047857]'
                    }`}
                  >
                    <PhoneCall className="size-3.5" />
                    {isTimerRunning ? 'End call' : 'Call now'}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate(`/leads/proforma?leadId=${currentLead.id}`)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white/12 hover:bg-white/20 px-3 text-xs font-medium text-white transition-colors cursor-pointer"
                  >
                    <FileSpreadsheet className="size-3.5" />
                    <span className="hidden sm:inline">Proforma</span>
                    {leadProformaMetrics.openCount > 0 ? (
                      <span
                        title={`${leadProformaMetrics.openCount} pending proforma(s)`}
                        className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black leading-none text-slate-950 tabular-nums"
                      >
                        {leadProformaMetrics.openCount}
                      </span>
                    ) : currentCart.length > 0 ? (
                      <span className="rounded bg-white/25 px-1.5 text-[10px] font-mono font-bold text-white tabular-nums">
                        {currentCart.length}
                      </span>
                    ) : null}
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditLeadOpen(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent hover:border-white/20 hover:bg-white/12 px-2.5 text-xs font-medium text-slate-100 cursor-pointer"
                  >
                    <Edit3 className="size-3.5" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openSmartTaskModal({
                        linkType: 'lead',
                        leadId: currentLead.id,
                        leadName: currentLead.firmName,
                        workspace: 'leads_acquisition',
                      })
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-2.5 text-xs font-semibold text-white shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="size-3.5" />
                    <span>Task</span>
                  </button>

                  {currentTransferPerm.allowed && currentLead.stage !== 'Converted' && (
                    <button
                      type="button"
                      onClick={() => setTransferModalOpen(true)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 px-2.5 text-xs font-semibold text-slate-100 hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      <ArrowRightLeft className="size-3.5" />
                      <span>Transfer</span>
                    </button>
                  )}

                  {currentLead.stage === 'Converted' ? (
                    <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 text-xs font-bold text-emerald-100">
                      <UserCheck className="size-3.5" />
                      <span>Converted ✓</span>
                    </span>
                  ) : currentLead.stage === 'Lost' ? (
                    <button
                      type="button"
                      onClick={() => setReactivateModalOpen(true)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-600 hover:bg-emerald-500 px-3 text-xs font-bold text-white cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Reactivate Lead</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const newestConvertible =
                          leadSavedProformas.find((pf) => canConvertProformaRecord(pf)) || null;
                        setOnboardState({
                          lead: currentLead,
                          initialProforma: newestConvertible,
                        });
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/20 hover:bg-emerald-500/35 px-2.5 text-xs font-semibold text-emerald-100 hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      <UserCheck className="size-3.5" />
                      <span>Onboard Client / Convert Sale</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Clean 4-Cell Divided Metric Strip (Always Readable — Never Collapses Away) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-white/12 bg-white/[0.04] divide-x divide-y lg:divide-y-0 divide-white/12">
              <div className="px-4 py-1.5 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-300">
                    Readiness
                  </span>
                  <span className="text-xs font-bold text-white tabular-nums">
                    {currentLead.readinessScore}<span className="font-normal text-slate-300">/100</span>
                  </span>
                </div>
                <div className="mt-1 h-[3px] w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#34D399]"
                    style={{ width: `${Math.min(100, currentLead.readinessScore)}%` }}
                  />
                </div>
              </div>

              <div className="px-4 py-1.5 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-2.5">
                <p className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-300">
                  Application
                </p>
                <p className="text-xs font-semibold text-white truncate">
                  {currentLead.licenseReadiness || 'Pending verification'}
                </p>
              </div>

              <div className="px-4 py-1.5 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-2.5">
                <p className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-300">
                  Est. order
                </p>
                <p className="text-xs font-bold text-white font-mono tabular-nums truncate">
                  {formatINR(currentLead.expectedFirstOrderValue)}{' '}
                  <span className="font-sans font-normal text-[10.5px] text-slate-300">
                    · {currentLead.interestedSegments.join(', ') || 'General'}
                  </span>
                </p>
              </div>

              <div className="px-4 py-1.5 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 [@media(min-width:1440px)_and_(min-height:820px)]:py-2.5">
                <p className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-300">
                  Standing
                </p>
                <p className="text-xs font-semibold truncate flex items-center gap-1.5">
                  <span
                    className={
                      availability?.availabilityStatus === 'Locked'
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }
                  >
                    {availability?.availabilityStatus === 'Locked'
                      ? 'Occupied'
                      : availability?.availabilityStatus === 'Non-Monopoly Open'
                        ? 'Non-monopoly'
                        : 'Vacant monopoly'}
                  </span>
                  <span className="text-white/25">·</span>
                  <button
                    type="button"
                    disabled={isTogglingDnd}
                    onClick={() => void handleToggleDndOptOut()}
                    className="text-[10.5px] font-medium text-slate-200 underline-offset-2 hover:underline hover:text-white cursor-pointer"
                  >
                    {isDndBlocked ? 'DPDP out' : 'DPDP in'}
                  </button>
                </p>
              </div>
            </div>

            {/* Integrated LAST CONTACT Footer Strip */}
            {lastCallSummary && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/12 bg-[#0F1D30]/55 px-4 py-1.5 [@media(min-width:1440px)_and_(min-height:820px)]:px-6 text-[11.5px]">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="font-mono text-[9.5px] font-semibold uppercase tracking-widest text-slate-300 shrink-0">
                    Last contact
                  </span>
                  <span className="text-white/95 truncate" title={lastCallSummary}>
                    {lastCallSummary}
                  </span>
                </div>
                {lastCallTimestamp && (
                  <span className="font-mono text-[10.5px] text-slate-300 whitespace-nowrap shrink-0 tabular-nums">
                    {lastCallTimestamp}
                  </span>
                )}
              </div>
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
                      ? 'border-[#1E3A5F] dark:border-sky-400 text-[#162338] dark:text-white'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{t.label}</span>
                  {t.pendingCount ? (
                    <span
                      title={`${t.pendingCount} pending proforma(s)`}
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                        active
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {t.pendingCount} pending
                    </span>
                  ) : (
                    t.badge !== undefined && (
                      <span
                        className={`rounded-full px-1.5 py-0 font-mono text-[10px] font-semibold tabular-nums ${
                          active
                            ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-sky-300'
                            : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )
                  )}
                </button>
              );
            })}
          </div>
          </div>

          {/* Inline Quick Confirm Bar sits cleanly below sticky header (scrolls away naturally) */}
          <QuickConfirmLeadBar lead={currentLead} />

          {/* Compact Pending Proforma Alert Strip (visible on all non-proforma tabs when open quote exists) */}
          {activeTab !== 'proformas' && leadProformaMetrics.openCount > 0 && (
            <PendingProformaCalloutBar
              workspaceMode="acquisition"
              proformas={leadSavedProformas}
              onView={(pf) => setAlterationState({ proforma: pf, subPane: 'preview' })}
              onModify={handleModifyLeadProforma}
              onDownloadPdf={handleDownloadLeadProformaPdf}
              onCancel={(pf) => setAlterationState({ proforma: pf, subPane: 'cancel' })}
              onOpenAllTab={() => setActiveTab('proformas')}
            />
          )}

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
                      Standard company franchise rates (Rate &amp; MRP) active for {currentLead.firmName}.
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
                        <th className="px-3 py-2.5 text-right font-bold">Rate</th>
                        <th className="px-3 py-2.5 text-right font-bold">MRP</th>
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
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-primary">
                              {formatINR(Number(product.ptr) > 0 ? product.ptr : Number(product.pts) > 0 ? product.pts : product.mrp)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">{formatINR(product.mrp)}</td>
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
              <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-[245px] rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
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

                {/* Dead Vault Lock Banner inside Right Rail when inspecting a Dead lead */}
                {(isDeadReadOnlyMode || currentLead.stage === 'Lost') && (
                  <div className="rounded-lg border border-rose-300 dark:border-rose-800/80 bg-rose-50/90 dark:bg-rose-950/35 p-3 space-y-2 text-xs text-rose-900 dark:text-rose-200">
                    <div className="flex items-start gap-2">
                      <Lock className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                      <div className="space-y-0.5">
                        <p className="font-bold">Dead Lead — Calling Outcomes Locked</p>
                        <p className="text-[11px] opacity-90">
                          Dead prospects stay strictly outside active calling loops. Reactivate first if this party wants to resume business.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReactivateModalOpen(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      <RotateCcw className="size-3.5" />
                      Reactivate into Active Pipeline
                    </button>
                  </div>
                )}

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

                {/* Smart Call Outcome & Funnel Stage Engine */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Call outcome (Keys 1–7)
                    </label>
                    <div className="flex items-center gap-2">
                      {currentLead.stage !== 'Converted' && currentLead.stage !== 'Lost' && (
                        <button
                          type="button"
                          onClick={() => setInvalidNumberConfirmOpen(true)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/35 hover:bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                          title="One-click mark Dead -> Contact Issue (Invalid / Wrong Number) and remove from queues"
                        >
                          <PhoneOff className="size-2.5" />
                          Invalid No.
                        </button>
                      )}
                      <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                        {selectedOutcome ? (selectedOutcome.isConnected ? 'Connected' : 'Unconnected / Exit') : 'Required'}
                      </span>
                    </div>
                  </div>

                  {/* Group 1: Connected Outcomes (1–5) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {UNIFIED_CALL_OUTCOMES.map((opt, idx) => {
                      const active = selectedOutcomeIdx === idx;
                      const isLostCard = opt.isTerminal;
                      const isRetryCard = opt.group === 'retry_or_exit' && !opt.isTerminal;
                      const activeClasses = isLostCard
                        ? 'border-rose-500 bg-rose-50/75 dark:bg-rose-950/35 text-slate-900 dark:text-white ring-1 ring-rose-500/25'
                        : isRetryCard
                          ? 'border-amber-500 bg-amber-50/75 dark:bg-amber-950/35 text-slate-900 dark:text-white ring-1 ring-amber-500/25'
                          : 'border-[#0F6B54] bg-emerald-50/65 dark:bg-emerald-950/35 text-slate-900 dark:text-white ring-1 ring-emerald-500/25';
                      const hintColor = isLostCard
                        ? 'text-rose-600 dark:text-rose-400'
                        : isRetryCard
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[#0F6B54] dark:text-emerald-400';

                      return (
                        <button
                          key={opt.outcome}
                          type="button"
                          onClick={() => handleSelectOutcome(idx)}
                          className={`relative rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                            isLostCard || isRetryCard ? '' : ''
                          } ${
                            active
                              ? activeClasses
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <p className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 leading-tight flex items-center gap-1.5">
                              <kbd className="inline-flex size-4 shrink-0 items-center justify-center rounded border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 font-mono text-[9.5px] font-bold text-slate-600 dark:text-slate-300">
                                {opt.shortcutKey}
                              </kbd>
                              <span>{opt.shortLabel}</span>
                            </p>
                            {active && (
                              <span
                                className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full text-white ${
                                  isLostCard
                                    ? 'bg-rose-600'
                                    : isRetryCard
                                      ? 'bg-amber-600'
                                      : 'bg-[#0F6B54]'
                                }`}
                              >
                                <Check className="size-2.5" />
                              </span>
                            )}
                          </div>
                          <p className={`text-[10px] font-medium mt-0.5 pl-5 ${hintColor}`}>
                            {opt.stageHint}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Repeat Unanswered Escalation Prompt */}
                  {selectedOutcome?.group === 'retry_or_exit' &&
                    !selectedOutcome.isTerminal &&
                    currentLeadStreak.streak >= 6 && (
                      <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/75 dark:bg-amber-950/35 px-2.5 py-1.5 text-[10.5px] font-medium text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                        <span>
                          Streak #{currentLeadStreak.streak + 1} unanswered — consider Breakup WA or 7× Unresponsive.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const lostIdx = UNIFIED_CALL_OUTCOMES.findIndex((o) => o.isTerminal);
                            if (lostIdx >= 0) {
                              handleSelectOutcome(lostIdx);
                              const spec = getDeadReasonMeta('unresponsive_7x');
                              setDeadReasonCode(spec.code);
                              setDeadReasonCategory(spec.category);
                              setLostReason(spec.legacyLostReason);
                            }
                          }}
                          className="shrink-0 rounded border border-amber-400 bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 cursor-pointer"
                        >
                          Mark 7× Dead
                        </button>
                      </div>
                    )}

                  {/* Smart Pipeline Stage Transition Indicator */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 px-2.5 py-2 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Stage
                        </span>
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {formatLeadStageLabel(currentLead.stage)}
                        </span>
                        {effectiveNextStage && (
                          <>
                            <ArrowRight className="size-3 text-slate-400" />
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                effectiveNextStage === 'Lost'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                                  : effectiveNextStage === 'Monopoly Reserved'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                                    : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                              }`}
                            >
                              {formatLeadStageLabel(effectiveNextStage)}
                            </span>
                            <span className="text-[9.5px] font-semibold uppercase text-slate-400">
                              {stageResolution.isLockedTerminal
                                ? 'Locked'
                                : stageResolution.source === 'manual'
                                  ? 'Manual'
                                  : 'Auto'}
                            </span>
                          </>
                        )}
                      </div>

                      {stageResolution.isLockedTerminal ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                          <Lock className="size-2.5" /> Locked Lost
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!selectedOutcome}
                          onClick={() => setOverrideStageOpen((v) => !v)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                        >
                          <SlidersHorizontal className="size-2.5" />
                          <span>{overrideStageOpen ? 'Close' : 'Change'}</span>
                        </button>
                      )}
                    </div>

                    {overrideStageOpen && !stageResolution.isLockedTerminal && selectedOutcome && (
                      <select
                        value={manualStage}
                        onChange={(e) => setManualStage((e.target.value as LeadStage) || '')}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-foreground"
                      >
                        <option value="">Use Outcome Auto-Stage ({selectedOutcome.stageHint})</option>
                        {LEAD_STAGES.filter((s) => s !== 'Converted').map((st) => {
                          const disableForward =
                            !selectedOutcome.isConnected &&
                            (st === 'Price List / Sample Kit Sent' ||
                              st === 'Pitching & Negotiation' ||
                              st === 'Monopoly Reserved');
                          return (
                            <option key={st} value={st} disabled={disableForward}>
                              {formatLeadStageLabel(st)}
                              {disableForward ? ' (requires Connected call)' : ''}
                            </option>
                          );
                        })}
                      </select>
                    )}
                  </div>

                  {/* Controlled 3-Bucket Dead / Lost Taxonomy Picker */}
                  {effectiveNextStage === 'Lost' && (
                    <div className="rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50/50 dark:bg-rose-950/25 p-2.5 space-y-2">
                      <ControlledDeadReasonPicker
                        selectedCode={deadReasonCode}
                        note={deadNote}
                        onChangeCode={(code, category, legacyReason) => {
                          setDeadReasonCode(code);
                          setDeadReasonCategory(category);
                          setLostReason(legacyReason);
                        }}
                        onChangeNote={setDeadNote}
                      />
                    </div>
                  )}

                  {/* Contextual Quick Workflow Strip */}
                  {selectedOutcome?.actionSuggestion === 'proforma' && (
                    <button
                      type="button"
                      disabled={isLoggingCall}
                      onClick={() => void handleLogCall(false, 'proforma')}
                      className="w-full flex items-center justify-between rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50/75 dark:bg-emerald-950/35 hover:bg-emerald-100 px-3 py-1.5 text-[11px] font-bold text-emerald-900 dark:text-emerald-100 cursor-pointer"
                    >
                      <span>Save Call &amp; Open Proforma Quote Builder</span>
                      <ArrowRight className="size-3.5" />
                    </button>
                  )}
                  {selectedOutcome?.actionSuggestion === 'sample' && (
                    <button
                      type="button"
                      onClick={() => setSampleModalOpen(true)}
                      className="w-full flex items-center justify-between rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50/75 dark:bg-sky-950/35 hover:bg-sky-100 px-3 py-1.5 text-[11px] font-bold text-sky-900 dark:text-sky-100 cursor-pointer"
                    >
                      <span>Dispatch Sample Kit Right Now</span>
                      <ArrowRight className="size-3.5" />
                    </button>
                  )}
                  {selectedOutcome?.actionSuggestion === 'onboard' && currentLead.stage !== 'Converted' && (
                    <button
                      type="button"
                      disabled={isLoggingCall}
                      onClick={() => void handleLogCall(false, 'onboard')}
                      className="w-full flex items-center justify-between rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50/75 dark:bg-emerald-950/35 hover:bg-emerald-100 px-3 py-1.5 text-[11px] font-bold text-emerald-900 dark:text-emerald-100 cursor-pointer"
                    >
                      <span>Save Call &amp; Onboard Partner to CRM</span>
                      <ArrowRight className="size-3.5" />
                    </button>
                  )}
                </div>

                {/* Next Follow-Up (Exact Date + Time Scheduler & Screen Alarm) */}
                {effectiveNextStage !== 'Lost' && (
                  <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 px-2.5 py-2">
                    <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={scheduleCallback}
                        onChange={(e) => setScheduleCallback(e.target.checked)}
                        className="size-3.5 rounded border-slate-300 text-[#0F6B54]"
                      />
                      <span>Schedule callback &amp; screen alarm</span>
                    </label>
                    {scheduleCallback && (() => {
                      const previewIso = localDateTimeToIso(nextFollowup);
                      const nearby = countNearbyScheduledCallbacks(
                        upcomingCallbacks,
                        previewIso,
                        currentLead?.id,
                      );
                      return (
                        <div className="space-y-1">
                          <FollowUpDateTimePicker
                            value={nextFollowup}
                            onChange={setNextFollowup}
                            variant="growth"
                          />
                          {nearby >= 2 && (
                            <p className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
                              {nearby} other callbacks are already booked near this time — consider staggering by +15m.
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Call Notes + AI Polish + Voice Dictation */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <label className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Call notes
                    </label>
                    <div className="inline-flex items-center gap-1.5">
                      <AIRemarkPolishButton
                        onClick={notesPolish.triggerManualPolish}
                        disabled={!callNotes.trim()}
                        isLoading={notesPolish.isLoading}
                        autoEnabled={notesPolish.autoEnabled}
                        onToggleAuto={notesPolish.toggleAutoSuggest}
                        variant="growth"
                      />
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
                      <button
                        type="button"
                        disabled={isTranscribingAudio}
                        onClick={() => void handleToggleGeminiMic()}
                        title="Record Hinglish audio & transcribe with Gemini AI"
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer disabled:opacity-60 ${
                          isGeminiMicActive
                            ? 'bg-rose-600 text-white animate-pulse'
                            : 'border border-emerald-300/70 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        {isGeminiMicActive ? <MicOff className="size-3" /> : <Mic className="size-3" />}
                        {isTranscribingAudio ? 'AI…' : isGeminiMicActive ? 'Stop AI' : 'Hinglish AI'}
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={callNotes}
                    onChange={(e) => {
                      setCallNotes(e.target.value);
                      if (notesQualityError) setNotesQualityError(null);
                    }}
                    placeholder="Capture distributor feedback, demanded products, opening order budget..."
                    className={`w-full rounded-lg border bg-white dark:bg-slate-900 px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 ${
                      notesQualityError
                        ? 'border-amber-500 focus:border-amber-500 focus:ring-amber-500/20'
                        : 'border-slate-200 dark:border-slate-700 focus:border-[#0F6B54] focus:ring-emerald-500/15'
                    }`}
                  />
                  {notesQualityError && (
                    <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      {notesQualityError}
                    </p>
                  )}
                  {noteContradiction && (
                    <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-2 text-[10.5px] text-amber-900 dark:text-amber-200 space-y-1.5">
                      <div className="flex items-start gap-1.5 font-medium">
                        <AlertTriangle className="size-3.5 shrink-0 text-amber-600 mt-0.5" />
                        <span>{noteContradiction.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectOutcome(noteContradiction.suggestedOutcomeIdx)}
                        className="rounded border border-amber-400 bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-100 hover:bg-amber-100/70 cursor-pointer"
                      >
                        {noteContradiction.buttonLabel}
                      </button>
                    </div>
                  )}
                  <AIRemarkSuggestionCard
                    isLoading={notesPolish.isLoading}
                    suggestion={notesPolish.suggestion}
                    selectedStyle={notesPolish.selectedStyle}
                    onSelectStyle={notesPolish.setSelectedStyle}
                    onApply={notesPolish.applySuggestion}
                    onDismiss={notesPolish.dismissSuggestion}
                    undoAvailable={notesPolish.undoText !== null}
                    onUndo={notesPolish.undoApply}
                    currentOutcomeLabel={selectedOutcome?.outcome || ''}
                    onApplyFollowUpDate={(isoDate) => {
                      const smartTime = smartDefaultTimeForDate(isoDate);
                      setScheduleCallback(true);
                      setNextFollowup(`${isoDate}T${smartTime}`);
                      addToast(`Follow-up set to ${formatCallbackIst(`${isoDate}T${smartTime}`)}`, 'info');
                    }}
                    onApplyOutcomeHint={handleApplyLeadOutcomeHint}
                    variant="growth"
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
                    disabled={isLoggingCall || !selectedOutcome || isDeadReadOnlyMode || currentLead.stage === 'Lost'}
                    onClick={() => void handleLogCall(true)}
                    className="w-full rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] py-2.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {currentLead.stage === 'Lost'
                      ? 'Locked (Lead is in Dead Vault)'
                      : isLoggingCall
                        ? 'Saving...'
                        : !selectedOutcome
                          ? 'Select Call Outcome (1–7) to Save'
                          : 'Save & next lead →'}
                  </button>
                  <button
                    type="button"
                    disabled={isLoggingCall || !selectedOutcome || isDeadReadOnlyMode || currentLead.stage === 'Lost'}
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
              <CallModeProformasPanel
                workspaceMode="acquisition"
                entityName={currentLead.firmName}
                proformas={leadSavedProformas}
                cartCount={currentCart.length}
                onCreateNew={() => navigate(`/leads/proforma?leadId=${currentLead.id}`)}
                onView={(pf) => setAlterationState({ proforma: pf, subPane: 'preview' })}
                onModify={handleModifyLeadProforma}
                onDownloadPdf={handleDownloadLeadProformaPdf}
                onCancel={(pf) => setAlterationState({ proforma: pf, subPane: 'cancel' })}
                onOpenHub={(pf) => setAlterationState({ proforma: pf, subPane: 'hub' })}
                renderPrimaryConvertAction={(pf) =>
                  canConvertProformaRecord(pf) && currentLead.stage !== 'Converted' ? (
                    <button
                      type="button"
                      onClick={() =>
                        setOnboardState({
                          lead: currentLead,
                          initialProforma: pf,
                        })
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                    >
                      <UserCheck className="size-3" />
                      Convert
                    </button>
                  ) : null
                }
              />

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
        onOpenConvert={(lead) =>
          setOnboardState({
            lead,
            initialProforma:
              acquisitionProformas.find(
                (pf) => pf.leadId === lead.id && canConvertProformaRecord(pf),
              ) || null,
          })
        }
      />
      <LeadToPartnerOnboardingModal
        isOpen={Boolean(onboardState)}
        lead={onboardState?.lead || null}
        initialProforma={onboardState?.initialProforma || null}
        availableProformas={
          onboardState
            ? acquisitionProformas.filter((pf) => pf.leadId === onboardState.lead.id)
            : []
        }
        onClose={() => setOnboardState(null)}
        onConfirm={async (payload) => {
          const res = await onboardLeadAndConvertProforma(payload);
          addToast(
            `${payload.firmName} onboarded to Partner CRM${
              res.proformaNo ? ` · ${res.proformaNo} booked to Ledger & SKU Velocity` : ''
            }`,
            'success',
          );
          return res;
        }}
        onOpenNewPartnerInCrm={(customerId) => {
          selectWorkspace('partner_crm');
          navigate(`/ledger/${customerId}`);
        }}
      />

      <InvalidNumberConfirmModal
        open={invalidNumberConfirmOpen}
        leadName={currentLead?.firmName || ''}
        phoneNormalized={currentLead?.phoneNormalized || ''}
        busy={invalidNumberBusy}
        onConfirm={() => void handleConfirmInvalidNumberDead()}
        onCancel={() => setInvalidNumberConfirmOpen(false)}
      />

      <TransferLeadsModal
        isOpen={transferModalOpen}
        leadsToTransfer={currentLead ? [currentLead] : []}
        onClose={() => setTransferModalOpen(false)}
      />

      <ProformaAlterationModal
        workspaceMode="acquisition"
        proforma={alterationState?.proforma || null}
        initialSubPane={alterationState?.subPane || 'hub'}
        linkedLead={
          alterationState?.proforma?.leadId
            ? leads.find((l) => l.id === alterationState.proforma.leadId) || null
            : currentLead
        }
        company={company}
        isSuperAdmin={isSuperAdmin || isOwnerSuperAdmin}
        onClose={() => setAlterationState(null)}
        onModify={handleModifyLeadProforma}
        onDuplicateSameParty={(pf) => {
          setAlterationState(null);
          navigate(
            `/leads/proforma?leadId=${pf.leadId || currentLead?.id || ''}&proformaId=${pf.id}&clone=1`,
          );
        }}
        onDuplicateDifferentParty={(pf) => {
          setAlterationState(null);
          navigate(`/leads/proforma?proformaId=${pf.id}&clone=1`);
          addToast('Quote cloned — click the lead header to switch prospect.', 'info');
        }}
        onDownloadPdf={handleDownloadLeadProformaPdf}
        onExportExcel={async (pf) => {
          try {
            await exportPartnerProformaXlsx(pf, company);
            addToast('Excel proforma downloaded.', 'success');
          } catch {
            addToast('Could not generate Excel file.', 'error');
          }
        }}
        onShareWhatsApp={async (pf) => {
          try {
            const text = buildPartnerWhatsAppText(pf, company);
            await navigator.clipboard.writeText(text);
            if (pf.leadId) {
              void recordAcquisitionProformaActivity({
                leadId: pf.leadId,
                proformaNumber: pf.proformaNumber,
                status: pf.status,
                grandTotal: pf.grandTotal,
                actionLabel: 'quote_sent',
              });
              if (!isDemoMode) {
                void logCrmActivity({
                  workspace: 'leads_acquisition',
                  actionType: 'whatsapp_sent',
                  entityType: 'proforma',
                  entityId: pf.id,
                  entityName: pf.billToFirm,
                  districtState: getProformaTerritoryFromRecord(pf),
                  outcome: 'WhatsApp Quote Copied',
                  summaryText: `Shared ${pf.proformaNumber} (${formatINR(pf.grandTotal)}) on WhatsApp`,
                  metadata: {
                    amount_inr: pf.grandTotal,
                    lead_id: pf.leadId,
                    proforma_number: pf.proformaNumber,
                    event: 'quote_sent',
                  },
                }).catch(() => {});
              }
            }
            addToast('WhatsApp quote copied (Rate & MRP only).', 'success');
          } catch {
            addToast('Clipboard permission denied.', 'error');
          }
        }}
        onOpenOnboardAndConvert={(pf) => {
          const targetLead = pf.leadId
            ? leads.find((l) => l.id === pf.leadId) || currentLead
            : currentLead;
          if (!targetLead) {
            addToast('Link this quote to an Acquisition Lead first to onboard.', 'error');
            return;
          }
          setAlterationState(null);
          setOnboardState({ lead: targetLead, initialProforma: pf });
        }}
        onOpenPartyLedger={(customerId) => {
          setAlterationState(null);
          selectWorkspace('partner_crm');
          navigate(`/ledger/${customerId}`);
        }}
        onMarkConverted={async (pf, billNo) => {
          const updated = await markLeadProformaConverted(pf.id, billNo);
          setAlterationState({ proforma: updated, subPane: 'hub' });
          addToast(`Marked ${updated.proformaNumber} converted (#${billNo})`, 'success');
        }}
        onMarkSentAccepted={async (
          pf: LeadProforma,
          nextStatus: 'Sent' | 'Accepted',
          advanceStage?: AcquisitionLeadAdvanceStage | null,
        ) => {
          const updated = await updateLeadProformaStatus(pf.id, nextStatus);
          setAlterationState({ proforma: updated, subPane: 'hub' });
          if (updated.leadId) {
            void recordAcquisitionProformaActivity({
              leadId: updated.leadId,
              proformaNumber: updated.proformaNumber,
              status: updated.status,
              grandTotal: updated.grandTotal,
              actionLabel: nextStatus === 'Sent' ? 'quote_sent' : 'proforma_created',
              notes: `${updated.proformaNumber} marked ${nextStatus} (${formatINR(updated.grandTotal)}).`,
            });
            if (!isDemoMode) {
              void logCrmActivity({
                workspace: 'leads_acquisition',
                actionType: 'proforma_generated',
                entityType: 'proforma',
                entityId: updated.id,
                entityName: updated.billToFirm,
                districtState: getProformaTerritoryFromRecord(updated),
                outcome: updated.status,
                summaryText: `${updated.proformaNumber} marked ${updated.status}`,
                metadata: {
                  amount_inr: updated.grandTotal,
                  lead_id: updated.leadId,
                  proforma_number: updated.proformaNumber,
                },
              }).catch(() => {});
            }
            if (advanceStage) {
              await updateLeadStage(updated.leadId, advanceStage);
            }
          }
          addToast(
            advanceStage
              ? `${updated.proformaNumber} marked ${updated.status} · Lead → ${advanceStage}`
              : `${updated.proformaNumber} marked ${updated.status}`,
            'success',
          );
        }}
        onCancelProforma={async (pf, reason) => {
          const updated = await cancelLeadProforma(pf.id, reason);
          setAlterationState({ proforma: updated, subPane: 'hub' });
          addToast(`Cancelled ${updated.proformaNumber} (number preserved for audit)`, 'info');
        }}
        onDeletePermanent={async (pf) => {
          await purgeLeadProforma(pf.id);
          setAlterationState(null);
          void refreshLeads();
          addToast(`Permanently deleted ${pf.proformaNumber}`, 'success');
        }}
      />

      <ReactivateDeadLeadModal
        isOpen={reactivateModalOpen}
        lead={currentLead}
        onClose={() => setReactivateModalOpen(false)}
        onReactivated={(updated) => {
          setQueueFilter('scheduled');
          setPinnedLeadId(updated.id);
        }}
      />
    </div>
  );
};

export default AcquisitionCallModePage;
