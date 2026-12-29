import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { useApp } from './AppContext';
import { logCrmActivity } from '../services/activityLogger';
import { emitScheduleUpdated } from '../components/common/FollowUpDateTimePicker';
import {
  formatIstTimestamp,
  formatTransferAuditRemarkIST,
  TRANSFER_REASONS,
} from '../lib/leadTransferEngine';
import {
  createDefaultAcquisitionTasks,
  createDefaultBattlecards,
  createDefaultCollaterals,
  createDefaultLeadProformas,
  createDefaultPitchAssets,
  createDefaultRateApprovals,
  createDefaultShareEvents,
  createDefaultTargets,
  createDefaultYearlyIncentiveSlabs,
  createDemoLeadsDataset,
} from '../data/mockLeads';
import {
  buildDistrictAvailabilityMap,
  buildTerritoryWhitespaceList,
  checkDuplicateLocally,
  computeNextReadinessScore,
  isConnectedDisposition,
  lookupDistrictAvailability,
  matchMasterStateAndDistrict,
  normalizeGstinCode,
  normalizeIndianPhone,
} from '../lib/leadsEngine';
import { inferDosageForm, loadPcdProductOverrides } from '../lib/pcdUnitEconomics';
import { getDeadReasonMeta, resolveDeadReasonFromLegacy } from '../lib/superAdminIntelligenceEngine';
import {
  mergeAllLeadSources,
  resolveSmartLeadSource,
  type SmartSourceResolution,
} from '../lib/leadSourceResolver';
import { upsertStructuredTag } from '../lib/partnerMetadata';
import { resolveProformaWorkspace, type ProformaWorkspaceMode } from '../lib/partnerProforma';
import {
  buildConvertedInvoiceFromProforma,
  canConvertProformaRecord,
  checkDistrictMonopolyConflicts,
  getIstTodayYmd,
} from '../lib/proformaConversion';
import * as leadsApi from '../services/leadsApi';
import {
  AcquisitionBattlecard,
  AcquisitionChannelSpend,
  AcquisitionCollateral,
  AcquisitionRateApproval,
  AcquisitionSequence,
  AcquisitionTarget,
  AcquisitionTask,
  AcquisitionTaskPriority,
  AcquisitionTaskStatus,
  BattlecardCategory,
  CollateralShareEvent,
  CollateralType,
  CompanyPitchAsset,
  ConvertLeadPayload,
  ConvertPartnerPiResult,
  DeadReasonCategory,
  DeadReasonCode,
  DistrictAvailabilityInfo,
  Lead,
  LeadActivity,
  LeadDeliveryStatus,
  LeadDuplicateMatch,
  LeadFormData,
  LeadKitType,
  LeadLostReason,
  LeadProforma,
  LeadSampleDispatch,
  LeadSource,
  LeadStage,
  OnboardLeadAndConvertPayload,
  OnboardLeadAndConvertResult,
  PitchAssetType,
  PitchCatalogProduct,
  ProformaStatus,
  RateApprovalRequestType,
  RateApprovalStatus,
  TerritoryWhitespaceInfo,
  UnifiedSearchPartyResult,
  YearlyIncentiveSlab,
} from '../types';

const DEMO_LEADS_STORAGE_KEY = 'madrosc_demo_leads_bundle_v3';

interface LeadsContextType {
  leads: Lead[];
  leadActivities: LeadActivity[];
  sampleDispatches: LeadSampleDispatch[];
  districtAvailabilityMap: Map<string, DistrictAvailabilityInfo>;
  territoryWhitespaceList: TerritoryWhitespaceInfo[];
  pitchCatalogProducts: PitchCatalogProduct[];
  topDemandingProducts: PitchCatalogProduct[];
  companyPitchAssets: CompanyPitchAsset[];
  yearlyIncentiveSlabs: YearlyIncentiveSlab[];
  leadProformas: LeadProforma[];
  rateApprovals: AcquisitionRateApproval[];
  proformaCartByLead: Record<string, PitchCatalogProduct[]>;
  battlecards: AcquisitionBattlecard[];
  collaterals: AcquisitionCollateral[];
  collateralShareEvents: CollateralShareEvent[];
  sequences: AcquisitionSequence[];
  channelSpend: AcquisitionChannelSpend[];
  acquisitionTargets: AcquisitionTarget[];
  acquisitionTasks: AcquisitionTask[];
  leadsLoading: boolean;
  availableSources: string[];
  addCustomLeadSource: (rawName: string) => Promise<SmartSourceResolution>;
  refreshLeads: () => Promise<void>;
  getDistrictAvailability: (state?: string | null, district?: string | null) => DistrictAvailabilityInfo | null;
  checkDuplicate: (phone?: string | null, gstin?: string | null, excludeLeadId?: string) => Promise<LeadDuplicateMatch>;
  addLead: (form: LeadFormData) => Promise<Lead>;
  bulkImportLeads: (forms: LeadFormData[]) => Promise<Lead[]>;
  mergeDuplicateLead: (params: {
    existingLeadId: string;
    newMolecules: string[];
    newSource?: string;
    newNotes?: string;
    reactivateDead?: boolean;
  }) => Promise<Lead>;
  toggleLeadDndOptOut: (leadId: string, doNotDisturb: boolean, optOutReason?: string | null) => Promise<Lead>;
  updateLeadStage: (
    leadId: string,
    stage: LeadStage,
    lostReason?: LeadLostReason | null,
    deadMeta?: {
      deadReasonCategory?: DeadReasonCategory | null;
      deadReasonCode?: DeadReasonCode | null;
      deadNote?: string | null;
    } | null,
  ) => Promise<Lead>;
  markLeadInvalidNumberDead: (params: {
    leadId: string;
    notes?: string;
    durationSeconds?: number;
  }) => Promise<Lead>;
  reassignLeads: (leadIds: string[], assignedTo: string) => Promise<void>;
  reactivateDeadLead: (params: {
    leadId: string;
    targetStage?: LeadStage;
    reason?: string;
    assignTo?: string;
    nextFollowupAt?: string | null;
  }) => Promise<Lead>;
  transferLeadsBetweenExecutives: (params: {
    leadIds: string[];
    toExecutiveName: string;
    toUserId?: string | null;
    reason: string;
    handoverNote?: string;
    resetHandoverSla?: boolean;
    includeDead?: boolean;
  }) => Promise<leadsApi.TransferLeadsRpcResult>;
  addDemandedMolecule: (leadId: string, molecule: string) => Promise<void>;
  removeDemandedMolecule: (leadId: string, molecule: string) => Promise<void>;
  updateLeadDemandNotes: (leadId: string, demandNotes: string) => Promise<void>;
  updateLeadDetails: (
    leadId: string,
    patch: Partial<{
      firmName: string;
      contactPerson: string;
      phoneNormalized: string;
      alternatePhone: string | null;
      cityTown: string | null;
      district: string;
      state: string;
      interestedSegments: string[];
      licenseReadiness: Lead['licenseReadiness'];
      expectedFirstOrderValue: number;
      source: Lead['source'];
      businessProfile: Lead['businessProfile'];
    }>,
  ) => Promise<Lead>;
  createPitchAsset: (input: {
    assetType: PitchAssetType;
    title: string;
    description: string;
    badgeTag: string;
    whatsappSnippet: string;
    isActive?: boolean;
  }) => Promise<CompanyPitchAsset>;
  updatePitchAsset: (
    id: string,
    patch: Partial<{
      assetType: PitchAssetType;
      title: string;
      description: string;
      badgeTag: string;
      whatsappSnippet: string;
      sortOrder: number;
      isActive: boolean;
    }>,
  ) => Promise<void>;
  reorderPitchAsset: (id: string, direction: 'up' | 'down') => Promise<void>;
  deletePitchAsset: (id: string) => Promise<void>;
  createBattlecard: (input: {
    category: BattlecardCategory;
    objectionTrigger: string;
    counterTalkingPoints: string[];
    commercialProof: string;
    whatsappProofSnippet: string;
    isActive?: boolean;
  }) => Promise<AcquisitionBattlecard>;
  updateBattlecard: (
    id: string,
    patch: Partial<{
      category: BattlecardCategory;
      objectionTrigger: string;
      counterTalkingPoints: string[];
      commercialProof: string;
      whatsappProofSnippet: string;
      sortOrder: number;
      isActive: boolean;
    }>,
  ) => Promise<void>;
  reorderBattlecard: (id: string, direction: 'up' | 'down') => Promise<void>;
  deleteBattlecard: (id: string) => Promise<void>;
  createCollateral: (input: {
    title: string;
    collateralType: CollateralType;
    segment: string;
    fileUrl: string;
    summaryNote: string;
    whatsappCaption: string;
    isActive?: boolean;
  }) => Promise<AcquisitionCollateral>;
  updateCollateral: (
    id: string,
    patch: Partial<{
      title: string;
      collateralType: CollateralType;
      segment: string;
      fileUrl: string;
      summaryNote: string;
      whatsappCaption: string;
      isActive: boolean;
    }>,
  ) => Promise<void>;
  deleteCollateral: (id: string) => Promise<void>;
  shareCollateralWithLead: (params: {
    collateralId: string;
    leadId: string;
    sharedVia: 'WhatsApp' | 'Email' | 'Link Copy';
  }) => Promise<{ event: CollateralShareEvent; shareUrl: string }>;
  recordDemoCollateralView: (token: string) => CollateralShareEvent | null;
  enrollLeadsInSequence: (leadIds: string[], sequenceId: string) => Promise<void>;
  advanceLeadSequenceStep: (leadId: string) => Promise<void>;
  unenrollLeadFromSequence: (leadId: string) => Promise<void>;
  createSequence: (input: {
    name: string;
    targetProfile: string;
    steps: AcquisitionSequence['steps'];
  }) => Promise<AcquisitionSequence>;
  upsertChannelSpend: (monthKey: string, source: LeadSource, spendAmount: number) => Promise<void>;
  logLeadCall: (params: {
    leadId: string;
    outcome: string;
    notes: string;
    nextFollowupAt?: string | null;
    nextStage?: LeadStage;
    durationSeconds?: number;
    isConnected?: boolean;
    lostReason?: LeadLostReason | null;
    deadReasonCategory?: DeadReasonCategory | null;
    deadReasonCode?: DeadReasonCode | null;
    deadNote?: string | null;
  }) => Promise<void>;
  rescheduleLeadFollowup: (leadId: string, nextFollowupAt: string) => Promise<Lead>;
  upsertExecutiveTarget: (input: {
    monthKey: string;
    executiveName: string;
    targetRevenue: number;
    targetConversions: number;
  }) => Promise<AcquisitionTarget>;
  createAcquisitionTask: (input: {
    title: string;
    description: string;
    priority: AcquisitionTaskPriority;
    dueAt: string;
    assignedTo: string;
    createdBy?: string;
    entityType?: 'LEAD' | 'CLIENT' | null;
    entityId?: string | null;
    entityName?: string | null;
    entityPhone?: string | null;
  }) => Promise<AcquisitionTask>;
  replyOrUpdateAcquisitionTask: (params: {
    taskId: string;
    status: AcquisitionTaskStatus;
    assigneeResponse?: string | null;
  }) => Promise<AcquisitionTask>;
  sendTaskReminder: (taskId: string) => Promise<AcquisitionTask>;
  searchLeadsAndClients: (query: string) => Promise<UnifiedSearchPartyResult[]>;
  toggleProformaCartSku: (leadId: string, product: PitchCatalogProduct) => void;
  clearProformaCart: (leadId: string) => void;
  createYearlySlab: (input: {
    financialYear: string;
    slabName: string;
    minAnnualTurnover: number;
    maxAnnualTurnover?: number | null;
    incentivePercent: number;
    bonusReward: string;
    giftArticleName?: string | null;
    giftCategory?: string | null;
    giftImageUrl?: string | null;
    appliesTo?: 'BOTH' | 'LEAD' | 'CLIENT';
    description: string;
    isActive?: boolean;
  }) => Promise<YearlyIncentiveSlab>;
  updateYearlySlab: (
    id: string,
    patch: Partial<{
      financialYear: string;
      slabName: string;
      minAnnualTurnover: number;
      maxAnnualTurnover: number | null;
      incentivePercent: number;
      bonusReward: string;
      giftArticleName: string | null;
      giftCategory: string | null;
      giftImageUrl: string | null;
      appliesTo: 'BOTH' | 'LEAD' | 'CLIENT';
      description: string;
      sortOrder: number;
      isActive: boolean;
    }>,
  ) => Promise<void>;
  reorderYearlySlab: (id: string, direction: 'up' | 'down') => Promise<void>;
  deleteYearlySlab: (id: string) => Promise<void>;
  saveLeadProforma: (
    proforma: Omit<LeadProforma, 'id' | 'createdAt' | 'updatedAt' | 'isDemo'> & { id?: string },
  ) => Promise<LeadProforma>;
  recordAcquisitionProformaActivity: (params: {
    leadId: string;
    proformaNumber: string;
    status: ProformaStatus;
    grandTotal: number;
    actionLabel: 'proforma_created' | 'quote_sent';
    notes?: string;
  }) => Promise<void>;
  cancelLeadProforma: (proformaId: string, reason: string) => Promise<LeadProforma>;
  markLeadProformaConverted: (proformaId: string, margBillNo: string) => Promise<LeadProforma>;
  updateLeadProformaStatus: (proformaId: string, status: ProformaStatus) => Promise<LeadProforma>;
  purgeLeadProforma: (proformaId: string) => Promise<void>;
  submitRateApproval: (input: {
    leadId: string;
    proformaId?: string | null;
    requestType: RateApprovalRequestType;
    productSummary: string;
    standardOffer: string;
    requestedOffer: string;
    expectedOrderValue: number;
    justification: string;
    routedTo: 'Team Lead' | 'Management';
  }) => Promise<AcquisitionRateApproval>;
  decideRateApproval: (params: {
    id: string;
    status: RateApprovalStatus;
    decisionNote: string;
    validUntil?: string | null;
  }) => Promise<AcquisitionRateApproval>;
  logLeadWhatsApp: (params: {
    leadId: string;
    templateName: string;
    renderedBody: string;
    activityType?: 'WhatsApp Pitch' | 'Price List Shared';
    outcome?: string;
  }) => Promise<void>;
  reserveLeadMonopoly: (leadId: string, hours?: number) => Promise<Lead>;
  releaseLeadMonopoly: (leadId: string) => Promise<Lead>;
  dispatchSampleKit: (params: {
    leadId: string;
    kitType: LeadKitType;
    courierPartner: string;
    awbNumber?: string;
    dispatchDate?: string;
  }) => Promise<LeadSampleDispatch>;
  updateSampleDispatchStatus: (dispatchId: string, status: LeadDeliveryStatus) => Promise<void>;
  convertLeadToClient: (payload: ConvertLeadPayload) => Promise<{
    success: boolean;
    clientId: string;
    leadId: string;
    allocatedCrmExecutive: string;
  }>;
  convertPartnerProformaToSale: (params: {
    proformaId: string;
    saleDate: string;
    margBillNo?: string | null;
    notes?: string | null;
  }) => Promise<ConvertPartnerPiResult>;
  onboardLeadAndConvertProforma: (
    payload: OnboardLeadAndConvertPayload,
  ) => Promise<OnboardLeadAndConvertResult>;
  resetDemoLeads: () => void;
}

const LeadsContext = createContext<LeadsContextType | undefined>(undefined);

function loadDemoBundle() {
  try {
    const raw = sessionStorage.getItem(DEMO_LEADS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.leads)) {
        const defaults = createDemoLeadsDataset();
        return {
          leads: parsed.leads as Lead[],
          activities: (parsed.activities || []) as LeadActivity[],
          dispatches: (parsed.dispatches || []) as LeadSampleDispatch[],
          pitchAssets: Array.isArray(parsed.pitchAssets) && parsed.pitchAssets.length > 0
            ? (parsed.pitchAssets as CompanyPitchAsset[])
            : defaults.pitchAssets,
          sequences: Array.isArray(parsed.sequences) && parsed.sequences.length > 0
            ? (parsed.sequences as AcquisitionSequence[])
            : defaults.sequences,
          channelSpend: Array.isArray(parsed.channelSpend) && parsed.channelSpend.length > 0
            ? (parsed.channelSpend as AcquisitionChannelSpend[])
            : defaults.channelSpend,
          battlecards: Array.isArray(parsed.battlecards) && parsed.battlecards.length > 0
            ? (parsed.battlecards as AcquisitionBattlecard[])
            : defaults.battlecards,
          collaterals: Array.isArray(parsed.collaterals) && parsed.collaterals.length > 0
            ? (parsed.collaterals as AcquisitionCollateral[])
            : defaults.collaterals,
          shareEvents: Array.isArray(parsed.shareEvents)
            ? (parsed.shareEvents as CollateralShareEvent[])
            : defaults.shareEvents,
          targets:
            Array.isArray(parsed.targets) && parsed.targets.length > 0
              ? (parsed.targets as AcquisitionTarget[])
              : defaults.targets,
          tasks:
            Array.isArray(parsed.tasks) && parsed.tasks.length > 0
              ? (parsed.tasks as AcquisitionTask[])
              : defaults.tasks,
          yearlySlabs:
            Array.isArray(parsed.yearlySlabs) && parsed.yearlySlabs.length > 0
              ? (parsed.yearlySlabs as YearlyIncentiveSlab[])
              : defaults.yearlySlabs,
          proformas:
            Array.isArray(parsed.proformas) && parsed.proformas.length > 0
              ? (parsed.proformas as LeadProforma[])
              : defaults.proformas,
          rateApprovals:
            Array.isArray(parsed.rateApprovals) && parsed.rateApprovals.length > 0
              ? (parsed.rateApprovals as AcquisitionRateApproval[])
              : defaults.rateApprovals,
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return createDemoLeadsDataset();
}

function saveDemoBundle(bundle: {
  leads: Lead[];
  activities: LeadActivity[];
  dispatches: LeadSampleDispatch[];
  pitchAssets: CompanyPitchAsset[];
  sequences: AcquisitionSequence[];
  channelSpend: AcquisitionChannelSpend[];
  battlecards: AcquisitionBattlecard[];
  collaterals: AcquisitionCollateral[];
  shareEvents: CollateralShareEvent[];
  targets?: AcquisitionTarget[];
  tasks?: AcquisitionTask[];
  yearlySlabs?: YearlyIncentiveSlab[];
  proformas?: LeadProforma[];
  rateApprovals?: AcquisitionRateApproval[];
}) {
  try {
    sessionStorage.setItem(DEMO_LEADS_STORAGE_KEY, JSON.stringify(bundle));
  } catch {
    // Ignore storage errors
  }
}

export const LeadsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session, userDisplayName, enterpriseRole, workspaceAccess } = useAuth();
  const {
    isDemoMode,
    customers,
    products: appProducts,
    invoices: appInvoices,
    addCustomer,
    addInvoice,
    addTask,
    retryLoadData,
  } = useApp();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadActivities, setLeadActivities] = useState<LeadActivity[]>([]);
  const [sampleDispatches, setSampleDispatches] = useState<LeadSampleDispatch[]>([]);
  const [companyPitchAssets, setCompanyPitchAssets] = useState<CompanyPitchAsset[]>(() =>
    createDefaultPitchAssets(true),
  );
  const [yearlyIncentiveSlabs, setYearlyIncentiveSlabs] = useState<YearlyIncentiveSlab[]>(() =>
    createDefaultYearlyIncentiveSlabs(true),
  );
  const [leadProformas, setLeadProformas] = useState<LeadProforma[]>(() =>
    createDefaultLeadProformas(true),
  );
  const [rateApprovals, setRateApprovals] = useState<AcquisitionRateApproval[]>(() =>
    createDefaultRateApprovals(true),
  );
  const [proformaCartByLead, setProformaCartByLead] = useState<Record<string, PitchCatalogProduct[]>>(
    {},
  );
  const [battlecards, setBattlecards] = useState<AcquisitionBattlecard[]>(() =>
    createDefaultBattlecards(true),
  );
  const [collaterals, setCollaterals] = useState<AcquisitionCollateral[]>(() =>
    createDefaultCollaterals(true),
  );
  const [collateralShareEvents, setCollateralShareEvents] = useState<CollateralShareEvent[]>(() =>
    createDefaultShareEvents(),
  );
  const [sequences, setSequences] = useState<AcquisitionSequence[]>([]);
  const [channelSpend, setChannelSpend] = useState<AcquisitionChannelSpend[]>([]);
  const [acquisitionTargets, setAcquisitionTargets] = useState<AcquisitionTarget[]>(() =>
    createDefaultTargets(true),
  );
  const [acquisitionTasks, setAcquisitionTasks] = useState<AcquisitionTask[]>(() =>
    createDefaultAcquisitionTasks(true),
  );
  const [dbAvailabilityRows, setDbAvailabilityRows] = useState<DistrictAvailabilityInfo[]>([]);
  const [dbWhitespaceRows, setDbWhitespaceRows] = useState<TerritoryWhitespaceInfo[]>([]);
  const [livePitchProducts, setLivePitchProducts] = useState<PitchCatalogProduct[]>([]);
  const [liveTopDemandingProducts, setLiveTopDemandingProducts] = useState<PitchCatalogProduct[]>([]);
  const [customSources, setCustomSources] = useState<string[]>([]);
  const [leadsLoading, setLeadsLoading] = useState(false);

  const actorName = userDisplayName || user?.email?.split('@')[0] || 'Executive';

  const resetDemoLeads = useCallback(() => {
    const fresh = createDemoLeadsDataset();
    saveDemoBundle(fresh);
    setLeads(fresh.leads);
    setLeadActivities(fresh.activities);
    setSampleDispatches(fresh.dispatches);
    setCompanyPitchAssets(fresh.pitchAssets);
    setYearlyIncentiveSlabs(fresh.yearlySlabs);
    setLeadProformas(fresh.proformas);
    setRateApprovals(fresh.rateApprovals);
    setProformaCartByLead({});
    setBattlecards(fresh.battlecards);
    setCollaterals(fresh.collaterals);
    setCollateralShareEvents(fresh.shareEvents);
    setSequences(fresh.sequences);
    setChannelSpend(fresh.channelSpend);
    setAcquisitionTargets(fresh.targets);
    setAcquisitionTasks(fresh.tasks);
    setDbAvailabilityRows([]);
    setDbWhitespaceRows([]);
  }, []);

  const refreshLeads = useCallback(async () => {
    if (isDemoMode) {
      const bundle = loadDemoBundle();
      setLeads(bundle.leads);
      setLeadActivities(bundle.activities);
      setSampleDispatches(bundle.dispatches);
      setCompanyPitchAssets(bundle.pitchAssets);
      setYearlyIncentiveSlabs(bundle.yearlySlabs);
      setLeadProformas(bundle.proformas);
      setRateApprovals(bundle.rateApprovals);
      setBattlecards(bundle.battlecards);
      setCollaterals(bundle.collaterals);
      setCollateralShareEvents(bundle.shareEvents);
      setSequences(bundle.sequences);
      setChannelSpend(bundle.channelSpend);
      setAcquisitionTargets(bundle.targets);
      setAcquisitionTasks(bundle.tasks);
      setDbAvailabilityRows([]);
      setDbWhitespaceRows([]);
      setLeadsLoading(false);
      return;
    }

    if (!user?.id || !session?.access_token) {
      setLeads([]);
      setLeadActivities([]);
      setSampleDispatches([]);
      setCompanyPitchAssets(createDefaultPitchAssets(false));
      setYearlyIncentiveSlabs(createDefaultYearlyIncentiveSlabs(false));
      setLeadProformas([]);
      setRateApprovals([]);
      setBattlecards(createDefaultBattlecards(false));
      setCollaterals(createDefaultCollaterals(false));
      setCollateralShareEvents([]);
      setSequences([]);
      setChannelSpend([]);
      setAcquisitionTargets(createDefaultTargets(false));
      setAcquisitionTasks([]);
      setDbAvailabilityRows([]);
      setDbWhitespaceRows([]);
      setLivePitchProducts([]);
      setLiveTopDemandingProducts([]);
      setLeadsLoading(false);
      return;
    }

    setLeadsLoading(true);
    try {
      const canFetchPitchCatalog =
        workspaceAccess === 'leads_acquisition' || workspaceAccess === 'both';
      const proformaScope: ProformaWorkspaceMode | undefined =
        workspaceAccess === 'partner_crm'
          ? 'partner_crm'
          : workspaceAccess === 'leads_acquisition'
            ? 'acquisition'
            : undefined;

      const [
        leadsRes,
        actsRes,
        dispRes,
        availRes,
        wsRes,
        pitchRes,
        topRes,
        assetsRes,
        slabsRes,
        proformasRes,
        approvalsRes,
        bcRes,
        colRes,
        shareRes,
        seqRes,
        spendRes,
        targetsRes,
        tasksRes,
        sourcesRes,
      ] = await Promise.all([
        leadsApi.fetchLeadsFromDb(false).catch(() => []),
        leadsApi.fetchLeadActivitiesFromDb(false).catch(() => []),
        leadsApi.fetchSampleDispatchesFromDb(false).catch(() => []),
        leadsApi.fetchDistrictAvailabilityView().catch(() => []),
        leadsApi.fetchTerritoryWhitespaceView().catch(() => []),
        canFetchPitchCatalog
          ? leadsApi.fetchPitchCatalogProductsFromDb().catch(() => [])
          : Promise.resolve([]),
        canFetchPitchCatalog
          ? leadsApi.fetchTopDemandingProductsFromDb().catch(() => [])
          : Promise.resolve([]),
        leadsApi.fetchCompanyPitchAssetsFromDb(false).catch(() => []),
        leadsApi.fetchYearlyIncentiveSlabsFromDb(false).catch(() => []),
        leadsApi.fetchLeadProformasFromDb(false, false, proformaScope).catch(() => []),
        leadsApi.fetchRateApprovalsFromDb(false).catch(() => []),
        leadsApi.fetchBattlecardsFromDb(false).catch(() => []),
        leadsApi.fetchCollateralsFromDb(false).catch(() => []),
        canFetchPitchCatalog
          ? leadsApi.fetchCollateralShareEventsFromDb(false).catch(() => [])
          : Promise.resolve([]),
        canFetchPitchCatalog
          ? leadsApi.fetchAcquisitionSequencesFromDb(false).catch(() => [])
          : Promise.resolve([]),
        canFetchPitchCatalog
          ? leadsApi.fetchChannelSpendFromDb(false).catch(() => [])
          : Promise.resolve([]),
        leadsApi.fetchAcquisitionTargetsFromDb(false).catch(() => []),
        canFetchPitchCatalog
          ? leadsApi.fetchAcquisitionTasksFromDb(false).catch(() => [])
          : Promise.resolve([]),
        canFetchPitchCatalog
          ? leadsApi.fetchLeadSourcesFromDb().catch(() => [])
          : Promise.resolve([]),
      ]);

      setLeads(leadsRes);
      setLeadActivities(actsRes);
      setSampleDispatches(dispRes);
      setDbAvailabilityRows(availRes);
      setDbWhitespaceRows(wsRes);
      setCompanyPitchAssets(assetsRes.length > 0 ? assetsRes : createDefaultPitchAssets(false));
      setYearlyIncentiveSlabs(
        slabsRes.length > 0 ? slabsRes : createDefaultYearlyIncentiveSlabs(false),
      );
      setLeadProformas(proformasRes);
      setRateApprovals(approvalsRes);
      setBattlecards(bcRes.length > 0 ? bcRes : createDefaultBattlecards(false));
      setCollaterals(colRes.length > 0 ? colRes : createDefaultCollaterals(false));
      setCollateralShareEvents(shareRes);
      setSequences(seqRes);
      setChannelSpend(spendRes);
      setAcquisitionTargets(targetsRes.length > 0 ? targetsRes : createDefaultTargets(false));
      setAcquisitionTasks(tasksRes);
      setCustomSources(sourcesRes);
      if (canFetchPitchCatalog) {
        setLivePitchProducts(pitchRes);
        setLiveTopDemandingProducts(topRes);
      }
    } finally {
      setLeadsLoading(false);
    }
  }, [isDemoMode, user?.id, session?.access_token, workspaceAccess]);

  const availableSources = useMemo(
    () =>
      mergeAllLeadSources(
        customSources,
        leads.map((l) => l.source),
        channelSpend.map((s) => s.source),
      ),
    [customSources, leads, channelSpend],
  );

  const addCustomLeadSource = useCallback(
    async (rawName: string): Promise<SmartSourceResolution> => {
      const resolved = resolveSmartLeadSource({
        rawSource: rawName,
        knownSources: availableSources,
        fallbackSource: 'Walk-In / Direct',
      });
      const canonical = resolved.canonicalSource;
      if (canonical && !availableSources.some((s) => s.toLowerCase() === canonical.toLowerCase())) {
        setCustomSources((prev) => mergeAllLeadSources(prev, [canonical]));
        if (!isDemoMode) {
          await leadsApi.upsertCustomLeadSourcesInDb([canonical]).catch(() => {});
        }
      }
      return resolved;
    },
    [availableSources, isDemoMode],
  );

  useEffect(() => {
    void refreshLeads();
  }, [refreshLeads]);

  useEffect(() => {
    const onDemoReset = () => {
      if (isDemoMode) {
        resetDemoLeads();
      }
    };
    window.addEventListener('madrosc:demo-reset', onDemoReset);
    return () => window.removeEventListener('madrosc:demo-reset', onDemoReset);
  }, [isDemoMode, resetDemoLeads]);

  // Persist Demo bundle mutations cleanly during session
  useEffect(() => {
    if (isDemoMode && leads.length > 0) {
      saveDemoBundle({
        leads,
        activities: leadActivities,
        dispatches: sampleDispatches,
        pitchAssets: companyPitchAssets,
        sequences,
        channelSpend,
        battlecards,
        collaterals,
        shareEvents: collateralShareEvents,
        targets: acquisitionTargets,
        tasks: acquisitionTasks,
        yearlySlabs: yearlyIncentiveSlabs,
        proformas: leadProformas,
        rateApprovals,
      });
    }
  }, [
    isDemoMode,
    leads,
    leadActivities,
    sampleDispatches,
    companyPitchAssets,
    sequences,
    channelSpend,
    battlecards,
    collaterals,
    collateralShareEvents,
    acquisitionTargets,
    acquisitionTasks,
    yearlyIncentiveSlabs,
    leadProformas,
    rateApprovals,
  ]);

  // Build canonical masked Pitch Catalog (strictly stripping landing cost, vendor, manufacturer)
  const pitchCatalogProducts = useMemo<PitchCatalogProduct[]>(() => {
    if (!isDemoMode && livePitchProducts.length > 0) {
      return livePitchProducts;
    }
    return appProducts
      .filter((p) => p.status !== 'Inactive')
      .map((p) => {
        const mrp = Number(p.mrp) || 0;
        const rawPtr = Number((p as any).ptr) || 0;
        const rawPts = Number((p as any).pts) || rawPtr;
        return {
          id: p.id,
          brandName: p.brandName,
          composition: p.composition,
          mrp,
          ptr: rawPtr,
          pts: rawPts,
          packing: p.packing,
          segment: p.segment || 'General',
          hsnCode: p.hsnCode || '30049099',
          gstPercentage: p.gstPercentage || 12,
          schemeLabel: (p as any).schemeText || 'Net',
          indicationSummary: p.indicationSummary || undefined,
          searchKeywords: p.searchKeywords || [],
          clinicalUses: p.clinicalUses || [],
          lifecycleTag: p.lifecycleTag || 'Standard',
          peakSeasonMonths: p.peakSeasonMonths || [],
          status: p.status,
        };
      });
  }, [isDemoMode, livePitchProducts, appProducts]);

  // Top Demanding Company Products (ranked from 90-day Phase 1 sales without ever exposing cost)
  const topDemandingProducts = useMemo<PitchCatalogProduct[]>(() => {
    if (!isDemoMode && liveTopDemandingProducts.length > 0) {
      return liveTopDemandingProducts;
    }
    const cutoff = Date.now() - 90 * 86_400_000;
    const unitsByBrand = new Map<string, number>();
    for (const inv of appInvoices) {
      const ts = new Date(inv.date).getTime();
      if (!Number.isNaN(ts) && ts < cutoff) continue;
      for (const item of inv.items || []) {
        const key = (item.productName || '').trim().toLowerCase();
        if (!key) continue;
        unitsByBrand.set(key, (unitsByBrand.get(key) || 0) + (Number(item.quantity) || 0));
      }
    }
    return [...pitchCatalogProducts]
      .map((p) => ({
        ...p,
        unitsSold90d: unitsByBrand.get((p.brandName || '').trim().toLowerCase()) || 0,
      }))
      .sort(
        (a, b) =>
          (b.unitsSold90d || 0) - (a.unitsSold90d || 0) ||
          Number(Boolean(b.isNewLaunch)) - Number(Boolean(a.isNewLaunch)) ||
          (a.brandName || '').localeCompare(b.brandName || ''),
      )
      .map((p, idx) => ({
        ...p,
        demandRank: idx + 1,
        demandTier:
          (p.unitsSold90d || 0) > 0 && idx < 5
            ? 'Top Mover'
            : (p.unitsSold90d || 0) > 0 && idx < 12
            ? 'Fast Moving'
            : p.isNewLaunch
            ? 'Priority Launch'
            : 'Core Demand',
      }));
  }, [isDemoMode, liveTopDemandingProducts, appInvoices, pitchCatalogProducts]);

  const districtAvailabilityMap = useMemo(
    () =>
      buildDistrictAvailabilityMap({
        customers: isDemoMode || workspaceAccess !== 'leads_acquisition' ? customers : [],
        leads,
        isDemoMode,
        dbRows: dbAvailabilityRows,
      }),
    [customers, leads, isDemoMode, dbAvailabilityRows, workspaceAccess],
  );

  const territoryWhitespaceList = useMemo(
    () =>
      buildTerritoryWhitespaceList({
        availabilityMap: districtAvailabilityMap,
        leads,
        customers: isDemoMode || workspaceAccess !== 'leads_acquisition' ? customers : [],
        isDemoMode,
        dbRows: dbWhitespaceRows,
      }),
    [districtAvailabilityMap, leads, customers, isDemoMode, workspaceAccess, dbWhitespaceRows],
  );

  const getDistrictAvailability = useCallback(
    (state?: string | null, district?: string | null): DistrictAvailabilityInfo | null => {
      const base = lookupDistrictAvailability(districtAvailabilityMap, state, district);
      if (!base) return null;
      const stLower = String(state || '').trim().toLowerCase();
      const distLower = String(district || '').trim().toLowerCase();
      const activeLeadCount = leads.filter(
        (l) =>
          l.stage !== 'Converted' &&
          l.stage !== 'Lost' &&
          String(l.state || '').trim().toLowerCase() === stLower &&
          String(l.district || '').trim().toLowerCase() === distLower,
      ).length;
      // Phase 4A: Leads NEVER lock or reserve a district. Only active Partner CRM Monopoly clients lock.
      if (base.availabilityStatus === 'Monopoly Reserved') {
        return {
          ...base,
          availabilityStatus:
            base.nonMonopolyCount > 0 ? 'Non-Monopoly Open' : 'Vacant - Monopoly Available',
          lockedByName: null,
          entityType: null,
          assignedTo: null,
          reservedUntil: null,
          hoursRemaining: null,
          activeLeadCount,
        };
      }
      return {
        ...base,
        activeLeadCount,
      };
    },
    [districtAvailabilityMap, leads],
  );

  const checkDuplicate = useCallback(
    async (phone?: string | null, gstin?: string | null, excludeLeadId?: string): Promise<LeadDuplicateMatch> => {
      if (isDemoMode) {
        return checkDuplicateLocally({
          phone,
          gstin,
          customers,
          leads,
          isDemoMode: true,
          excludeLeadId,
        });
      }

      const rpcRes = await leadsApi.checkLeadDuplicateInDb({
        phone,
        gstin,
        isDemo: false,
      });
      if (rpcRes && rpcRes.matchType !== 'NONE') {
        if (excludeLeadId && rpcRes.matchType === 'LEAD' && rpcRes.id === excludeLeadId) {
          return { matchType: 'NONE' };
        }
        return rpcRes;
      }

      return checkDuplicateLocally({
        phone,
        gstin,
        customers,
        leads,
        isDemoMode: false,
        excludeLeadId,
      });
    },
    [isDemoMode, customers, leads],
  );

  const addLead = useCallback(
    async (form: LeadFormData): Promise<Lead> => {
      const matched = matchMasterStateAndDistrict(form.state, form.district);
      const canonicalForm: LeadFormData = {
        ...form,
        state: matched.state || form.state,
        district: matched.district || form.district,
        phoneNormalized: normalizeIndianPhone(form.phoneNormalized),
      };

      if (isDemoMode) {
        const nowIso = new Date().toISOString();
        const nextNum = 101 + leads.length;
        const newLead: Lead = {
          id: `demo-lead-${Date.now()}`,
          leadCode: `LD-2026-0${nextNum}`,
          firmName: canonicalForm.firmName.trim(),
          contactPerson: canonicalForm.contactPerson.trim(),
          phoneNormalized: canonicalForm.phoneNormalized,
          alternatePhone: canonicalForm.alternatePhone ? normalizeIndianPhone(canonicalForm.alternatePhone) : null,
          whatsappNumber: canonicalForm.whatsappNumber
            ? normalizeIndianPhone(canonicalForm.whatsappNumber)
            : canonicalForm.phoneNormalized,
          email: canonicalForm.email?.trim() || null,
          state: canonicalForm.state ?? null,
          district: canonicalForm.district ?? null,
          cityTown: canonicalForm.cityTown?.trim() || null,
          locationConfirmed: canonicalForm.locationConfirmed ?? Boolean(canonicalForm.state && canonicalForm.district),
          rawLocationHint: canonicalForm.rawLocationHint?.trim() || null,
          firmNameConfirmed: canonicalForm.firmNameConfirmed ?? true,
          source: canonicalForm.source,
          campaignName: canonicalForm.campaignName?.trim() || null,
          businessProfile: canonicalForm.businessProfile,
          licenseReadiness: canonicalForm.licenseReadiness,
          gstin: canonicalForm.gstin ? normalizeGstinCode(canonicalForm.gstin) : null,
          dl20bNumber: canonicalForm.dl20bNumber?.trim() || null,
          dl20bExpiry: canonicalForm.dl20bExpiry || null,
          dl21bNumber: canonicalForm.dl21bNumber?.trim() || null,
          dl21bExpiry: canonicalForm.dl21bExpiry || null,
          expectedFirstOrderValue: Number(canonicalForm.expectedFirstOrderValue) || 0,
          interestedSegments: canonicalForm.interestedSegments || [],
          demandedMolecules: canonicalForm.demandedMolecules || [],
          demandNotes: canonicalForm.demandNotes?.trim() || null,
          readinessScore: canonicalForm.licenseReadiness === 'Verified 20B/21B + GST' ? 75 : 55,
          callAttempts: 0,
          callsConnected: 0,
          lastCallDisposition: null,
          sequenceId: null,
          sequenceStep: 0,
          nextBestAction: 'First-touch dial within 15m SLA window',
          stage: 'New',
          assignedTo: canonicalForm.assignedTo || 'Unassigned',
          assignedAt: nowIso,
          firstContactedAt: null,
          nextFollowupAt: canonicalForm.nextFollowupAt || new Date(Date.now() + 15 * 60_000).toISOString(),
          slaBreached: false,
          whatsappOptIn: canonicalForm.whatsappOptIn ?? true,
          consentSource: canonicalForm.consentSource || canonicalForm.source || 'Manual Entry',
          consentCapturedAt: nowIso,
          doNotDisturb: false,
          optOutReason: null,
          isDemo: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const initAct: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: newLead.id,
          activityType: 'Note',
          outcome: 'Lead Created',
          notes: `Captured from ${newLead.source}. 15-min Speed-to-Lead SLA active.`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => [newLead, ...prev]);
        setLeadActivities((prev) => [initAct, ...prev]);
        return newLead;
      }

      const created = await leadsApi.createLeadInDb(canonicalForm, false);
      if (canonicalForm.source) {
        const resolvedSrc = resolveSmartLeadSource({
          rawSource: canonicalForm.source,
          knownSources: availableSources,
        }).canonicalSource;
        if (!customSources.some((s) => s.toLowerCase() === resolvedSrc.toLowerCase())) {
          setCustomSources((prev) => mergeAllLeadSources(prev, [resolvedSrc]));
          void leadsApi.upsertCustomLeadSourcesInDb([resolvedSrc]).catch(() => {});
        }
      }
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId: created.id,
          activityType: 'Note',
          outcome: 'Lead Created',
          notes: `Captured from ${created.source}. 15-min Speed-to-Lead SLA active.`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setLeads((prev) => [created, ...prev]);
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return created;
    },
    [isDemoMode, leads.length, actorName, availableSources, customSources],
  );

  const bulkImportLeads = useCallback(
    async (forms: LeadFormData[]): Promise<Lead[]> => {
      if (forms.length === 0) return [];
      const canonicalForms = forms.map((f) => {
        const matched = matchMasterStateAndDistrict(f.state, f.district);
        return {
          ...f,
          state: matched.state || f.state,
          district: matched.district || f.district,
          phoneNormalized: normalizeIndianPhone(f.phoneNormalized),
        };
      });

      if (isDemoMode) {
        const nowIso = new Date().toISOString();
        const created: Lead[] = canonicalForms.map((f, idx) => ({
          id: `demo-lead-csv-${Date.now()}-${idx}`,
          leadCode: `LD-2026-0${200 + leads.length + idx}`,
          firmName: f.firmName.trim(),
          contactPerson: f.contactPerson.trim(),
          phoneNormalized: f.phoneNormalized,
          alternatePhone: f.alternatePhone ? normalizeIndianPhone(f.alternatePhone) : null,
          whatsappNumber: f.whatsappNumber ? normalizeIndianPhone(f.whatsappNumber) : f.phoneNormalized,
          email: f.email?.trim() || null,
          state: f.state ?? null,
          district: f.district ?? null,
          cityTown: f.cityTown?.trim() || f.district || null,
          locationConfirmed: f.locationConfirmed ?? Boolean(f.state && f.district),
          rawLocationHint: f.rawLocationHint?.trim() || null,
          firmNameConfirmed: f.firmNameConfirmed ?? true,
          source: f.source || 'Bulk CSV',
          campaignName: f.campaignName?.trim() || 'Bulk CSV Import',
          businessProfile: f.businessProfile || 'Existing Pharma Distributor',
          licenseReadiness: f.licenseReadiness || 'Applied / Under Process',
          gstin: f.gstin ? normalizeGstinCode(f.gstin) : null,
          expectedFirstOrderValue: Number(f.expectedFirstOrderValue) || 85000,
          interestedSegments: f.interestedSegments || ['General'],
          demandedMolecules: f.demandedMolecules || [],
          demandNotes: f.demandNotes?.trim() || null,
          readinessScore: 55,
          callAttempts: 0,
          callsConnected: 0,
          lastCallDisposition: null,
          sequenceId: null,
          sequenceStep: 0,
          nextBestAction: 'First-touch dial within 15m SLA window',
          stage: 'New',
          assignedTo: f.assignedTo || 'Unassigned',
          assignedAt: nowIso,
          nextFollowupAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          slaBreached: false,
          whatsappOptIn: f.whatsappOptIn ?? true,
          consentSource: f.consentSource || 'Bulk CSV',
          consentCapturedAt: nowIso,
          doNotDisturb: false,
          optOutReason: null,
          isDemo: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        }));
        setLeads((prev) => [...created, ...prev]);
        return created;
      }

      const created = await leadsApi.bulkCreateLeadsInDb(canonicalForms, false);
      const batchSources = Array.from(
        new Set(
          canonicalForms
            .map((f) => resolveSmartLeadSource({ rawSource: f.source, knownSources: availableSources }).canonicalSource)
            .filter(Boolean),
        ),
      );
      if (batchSources.length > 0) {
        setCustomSources((prev) => mergeAllLeadSources(prev, batchSources));
        void leadsApi.upsertCustomLeadSourcesInDb(batchSources).catch(() => {});
      }
      setLeads((prev) => [...created, ...prev]);
      return created;
    },
    [isDemoMode, leads.length, availableSources],
  );

  const updateLeadStage = useCallback(
    async (
      leadId: string,
      stage: LeadStage,
      lostReason?: LeadLostReason | null,
      deadMeta?: {
        deadReasonCategory?: DeadReasonCategory | null;
        deadReasonCode?: DeadReasonCode | null;
        deadNote?: string | null;
      } | null,
    ): Promise<Lead> => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) throw new Error('Lead not found');
      if (target.stage === 'Converted') throw new Error('Converted leads are read-only.');

      const nowIso = new Date().toISOString();
      const clearingHold = target.stage === 'Monopoly Reserved' && stage !== 'Monopoly Reserved';
      const resolvedDead =
        stage === 'Lost'
          ? resolveDeadReasonFromLegacy(lostReason, deadMeta?.deadReasonCategory, deadMeta?.deadReasonCode)
          : null;
      const deadSpec = resolvedDead ? getDeadReasonMeta(resolvedDead.code, resolvedDead.category) : null;
      const effectiveLostReason =
        stage === 'Lost' ? (lostReason || (deadSpec?.legacyLostReason as LeadLostReason) || 'Other') : null;
      const cleanDeadNote = stage === 'Lost' ? (deadMeta?.deadNote?.trim() || null) : null;

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          stage,
          lostReason: effectiveLostReason,
          deadReasonCategory: stage === 'Lost' ? resolvedDead?.category || null : null,
          deadReasonCode: stage === 'Lost' ? resolvedDead?.code || null : null,
          deadNote: cleanDeadNote,
          markedDeadAt: stage === 'Lost' ? nowIso : null,
          nextFollowupAt: stage === 'Lost' ? null : target.nextFollowupAt,
          monopolyReservedUntil: clearingHold ? null : target.monopolyReservedUntil,
          territoryLockType: clearingHold ? null : target.territoryLockType,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId,
          activityType: 'Stage Change',
          outcome: stage,
          notes:
            stage === 'Lost'
              ? `Marked Dead / Lost · ${deadSpec?.label || effectiveLostReason}${cleanDeadNote ? ` (${cleanDeadNote})` : ''}`
              : `Moved stage to ${stage}`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        if (stage === 'Lost') {
          setAcquisitionTasks((prev) =>
            prev.map((t) =>
              t.entityType === 'LEAD' && t.entityId === leadId && t.status !== 'Completed'
                ? {
                    ...t,
                    status: 'Completed',
                    assigneeResponse: t.assigneeResponse || 'Auto-closed: Lead marked Dead / Lost',
                    respondedAt: nowIso,
                    updatedAt: nowIso,
                  }
                : t,
            ),
          );
          emitScheduleUpdated();
        }
        return updated;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, {
        stage,
        lostReason: effectiveLostReason,
        deadReasonCategory: stage === 'Lost' ? resolvedDead?.category || null : null,
        deadReasonCode: stage === 'Lost' ? resolvedDead?.code || null : null,
        deadNote: cleanDeadNote,
        markedDeadAt: stage === 'Lost' ? nowIso : null,
        ...(stage === 'Lost' ? { nextFollowupAt: null } : {}),
        ...(clearingHold ? { monopolyReservedUntil: null, territoryLockType: null } : {}),
      });
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId,
          activityType: 'Stage Change',
          outcome: stage,
          notes:
            stage === 'Lost'
              ? `Marked Dead / Lost · ${deadSpec?.label || effectiveLostReason}${cleanDeadNote ? ` (${cleanDeadNote})` : ''}`
              : `Moved stage to ${stage}`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      if (act) setLeadActivities((prev) => [act, ...prev]);
      if (stage === 'Lost') {
        setAcquisitionTasks((prev) =>
          prev.map((t) =>
            t.entityType === 'LEAD' && t.entityId === leadId && t.status !== 'Completed'
              ? {
                  ...t,
                  status: 'Completed',
                  assigneeResponse: t.assigneeResponse || 'Auto-closed: Lead marked Dead / Lost',
                  respondedAt: nowIso,
                  updatedAt: nowIso,
                }
              : t,
          ),
        );
        emitScheduleUpdated();
      }
      void logCrmActivity({
        userName: actorName,
        workspace: 'leads_acquisition',
        actionType: 'lead_stage_changed',
        entityType: 'lead',
        entityId: leadId,
        entityName: target.firmName,
        summaryText: `Stage changed to ${stage}${stage === 'Lost' ? ` (${deadSpec?.label || effectiveLostReason})` : ''}`,
      }).catch(() => {});
      return updated;
    },
    [leads, isDemoMode, actorName],
  );

  const markLeadInvalidNumberDead = useCallback(
    async (params: { leadId: string; notes?: string; durationSeconds?: number }): Promise<Lead> => {
      const target = leads.find((l) => l.id === params.leadId);
      if (!target) throw new Error('Lead not found');
      if (target.stage === 'Converted') throw new Error('Converted leads cannot be marked dead.');

      const nowIso = new Date().toISOString();
      const firstContactedAt = target.firstContactedAt || nowIso;
      const cleanNote = params.notes?.trim() || 'Invalid / Wrong Number verified on call';
      const outcomeLabel = 'Wrong Number / Invalid Lead';

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          firstContactedAt,
          stage: 'Lost',
          lostReason: 'Wrong Number / Invalid Lead',
          deadReasonCategory: 'contact_junk',
          deadReasonCode: 'invalid_wrong_number',
          deadNote: cleanNote,
          markedDeadAt: nowIso,
          nextFollowupAt: null,
          callAttempts: (target.callAttempts || 0) + 1,
          lastCallDisposition: outcomeLabel,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-inv-${Date.now()}`,
          leadId: target.id,
          activityType: 'Call',
          outcome: outcomeLabel,
          notes: cleanNote,
          performedBy: actorName,
          durationSeconds: Math.max(0, Math.round(params.durationSeconds || 0)),
          isConnected: false,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        setAcquisitionTasks((prev) =>
          prev.map((t) =>
            t.entityType === 'LEAD' && t.entityId === target.id && t.status !== 'Completed'
              ? {
                  ...t,
                  status: 'Completed',
                  assigneeResponse: t.assigneeResponse || 'Auto-closed: Invalid Number marked Dead',
                  respondedAt: nowIso,
                  updatedAt: nowIso,
                }
              : t,
          ),
        );
        emitScheduleUpdated();
        return updated;
      }

      const updated = await leadsApi.updateLeadInDb(target.id, {
        firstContactedAt,
        stage: 'Lost',
        lostReason: 'Wrong Number / Invalid Lead',
        deadReasonCategory: 'contact_junk',
        deadReasonCode: 'invalid_wrong_number',
        deadNote: cleanNote,
        markedDeadAt: nowIso,
        nextFollowupAt: null,
        callAttempts: (target.callAttempts || 0) + 1,
        lastCallDisposition: outcomeLabel,
      });
      const act = await leadsApi.logLeadActivityInDb({
        leadId: target.id,
        activityType: 'Call',
        outcome: outcomeLabel,
        notes: cleanNote,
        performedBy: actorName,
        durationSeconds: Math.max(0, Math.round(params.durationSeconds || 0)),
        isConnected: false,
        isDemo: false,
      });
      setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
      setLeadActivities((prev) => [act, ...prev]);
      setAcquisitionTasks((prev) =>
        prev.map((t) =>
          t.entityType === 'LEAD' && t.entityId === target.id && t.status !== 'Completed'
            ? {
                ...t,
                status: 'Completed',
                assigneeResponse: t.assigneeResponse || 'Auto-closed: Invalid Number marked Dead',
                respondedAt: nowIso,
                updatedAt: nowIso,
              }
            : t,
        ),
      );
      emitScheduleUpdated();
      void logCrmActivity({
        userName: actorName,
        workspace: 'leads_acquisition',
        actionType: 'lead_stage_changed',
        entityType: 'lead',
        entityId: target.id,
        entityName: target.firmName,
        summaryText: `Marked Dead → Contact Issue (Invalid / Wrong Number): ${cleanNote}`,
      }).catch(() => {});
      return updated;
    },
    [leads, isDemoMode, actorName],
  );

  const reassignLeads = useCallback(
    async (leadIds: string[], assignedTo: string) => {
      if (leadIds.length === 0) return;
      if (isDemoMode) {
        const idSet = new Set(leadIds);
        setLeads((prev) =>
          prev.map((l) =>
            idSet.has(l.id) && l.stage !== 'Converted'
              ? { ...l, assignedTo, updatedAt: new Date().toISOString() }
              : l,
          ),
        );
        return;
      }
      await Promise.all(
        leadIds.map((id) => leadsApi.updateLeadInDb(id, { assignedTo })),
      );
      setLeads((prev) =>
        prev.map((l) => (leadIds.includes(l.id) ? { ...l, assignedTo } : l)),
      );
    },
    [isDemoMode],
  );

  const reactivateDeadLead = useCallback(
    async (params: {
      leadId: string;
      targetStage?: LeadStage;
      reason?: string;
      assignTo?: string;
      nextFollowupAt?: string | null;
    }): Promise<Lead> => {
      const target = leads.find((l) => l.id === params.leadId);
      if (!target) throw new Error('Lead not found');
      if (target.stage !== 'Lost') throw new Error('Only Dead / Lost leads can be reactivated.');

      const nowIso = new Date().toISOString();
      const targetStage = params.targetStage || 'Qualified';
      const nextExec = params.assignTo?.trim() || target.assignedTo || 'Unassigned';
      const nextFollowup = params.nextFollowupAt || new Date(Date.now() + 2 * 3600_000).toISOString();
      const istTime = formatIstTimestamp(nowIso);
      const reasonClean = params.reason?.trim() || 'Explicit reactivation from Dead Vault';

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          stage: targetStage,
          assignedTo: nextExec,
          lostReason: null,
          deadReasonCategory: null,
          deadReasonCode: null,
          deadNote: null,
          markedDeadAt: null,
          pendingReinquiryAlert: false,
          pendingReinquiryNote: null,
          reactivatedAt: nowIso,
          reactivatedBy: actorName,
          nextFollowupAt: nextFollowup,
          slaBreached: false,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-react-${Date.now()}`,
          leadId: target.id,
          activityType: 'Stage Change',
          outcome: 'Reactivated from Dead',
          notes: `Reactivated from Dead Vault → ${targetStage} by ${actorName} on ${istTime} · Reason: ${reasonClean}`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        emitScheduleUpdated();
        return updated;
      }

      const updated = await leadsApi.reactivateDeadLeadInDb({
        leadId: params.leadId,
        targetStage,
        reason: reasonClean,
        assignTo: nextExec,
        nextFollowupAt: nextFollowup,
      });
      setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
      await refreshLeads();
      emitScheduleUpdated();
      void logCrmActivity({
        userName: actorName,
        workspace: 'leads_acquisition',
        actionType: 'lead_stage_changed',
        entityType: 'lead',
        entityId: target.id,
        entityName: target.firmName,
        summaryText: `Reactivated from Dead Vault → ${targetStage} · Reason: ${reasonClean}`,
      }).catch(() => {});
      return updated;
    },
    [leads, isDemoMode, actorName, refreshLeads],
  );

  const transferLeadsBetweenExecutives = useCallback(
    async (params: {
      leadIds: string[];
      toExecutiveName: string;
      toUserId?: string | null;
      reason: string;
      handoverNote?: string;
      resetHandoverSla?: boolean;
      includeDead?: boolean;
    }): Promise<leadsApi.TransferLeadsRpcResult> => {
      if (params.leadIds.length === 0) {
        return {
          success: true,
          transferredCount: 0,
          skippedConvertedCount: 0,
          skippedDeadCount: 0,
          toExecutive: params.toExecutiveName,
          transferredBy: actorName,
          transferredAt: new Date().toISOString(),
        };
      }
      const nowIso = new Date().toISOString();
      const toExec = params.toExecutiveName.trim();
      const reasonClean = params.reason?.trim() || TRANSFER_REASONS[0];
      const resetSla = params.resetHandoverSla ?? true;
      const includeDead = Boolean(params.includeDead);

      if (isDemoMode) {
        const idSet = new Set(params.leadIds);
        let transferredCount = 0;
        let skippedConvertedCount = 0;
        let skippedDeadCount = 0;
        const auditActs: LeadActivity[] = [];
        const transferredLeadIds = new Set<string>();

        setLeads((prev) =>
          prev.map((l) => {
            if (!idSet.has(l.id)) return l;
            if (l.stage === 'Converted') {
              skippedConvertedCount += 1;
              return l;
            }
            if (l.stage === 'Lost' && !includeDead) {
              skippedDeadCount += 1;
              return l;
            }
            const prevOwner = (l.assignedTo || '').trim() || 'Unassigned';
            if (prevOwner.toLowerCase() === toExec.toLowerCase()) {
              return l;
            }
            transferredCount += 1;
            transferredLeadIds.add(l.id);
            auditActs.push({
              id: `demo-la-tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              leadId: l.id,
              activityType: 'Note',
              outcome: 'Lead Transferred',
              notes: formatTransferAuditRemarkIST({
                fromExecutive: prevOwner,
                toExecutive: toExec,
                transferredBy: actorName,
                timestampIso: nowIso,
                reason: reasonClean,
                handoverNote: params.handoverNote,
              }),
              performedBy: actorName,
              isDemo: true,
              createdAt: nowIso,
            });
            return {
              ...l,
              assignedTo: toExec,
              assignedAt: resetSla && l.stage !== 'Lost' ? nowIso : l.assignedAt,
              slaBreached: resetSla && l.stage !== 'Lost' ? false : l.slaBreached,
              transferredAt: nowIso,
              transferredFrom: prevOwner,
              transferredBy: actorName,
              transferReason: reasonClean,
              updatedAt: nowIso,
            };
          }),
        );

        if (auditActs.length > 0) {
          setLeadActivities((prev) => [...auditActs, ...prev]);
        }
        if (transferredLeadIds.size > 0) {
          setAcquisitionTasks((prev) =>
            prev.map((t) =>
              t.entityType === 'LEAD' && t.entityId && transferredLeadIds.has(t.entityId) && t.status !== 'Completed'
                ? { ...t, assignedTo: toExec, updatedAt: nowIso }
                : t,
            ),
          );
          emitScheduleUpdated();
        }

        return {
          success: true,
          transferredCount,
          skippedConvertedCount,
          skippedDeadCount,
          toExecutive: toExec,
          toUserId: params.toUserId || null,
          transferredBy: actorName,
          transferredAt: nowIso,
        };
      }

      const result = await leadsApi.transferLeadsBetweenExecutivesInDb({
        leadIds: params.leadIds,
        toExecutiveName: toExec,
        toUserId: params.toUserId || null,
        reason: reasonClean,
        handoverNote: params.handoverNote,
        resetHandoverSla: resetSla,
        includeDead,
      });

      await refreshLeads();
      emitScheduleUpdated();
      void logCrmActivity({
        userName: actorName,
        workspace: 'leads_acquisition',
        actionType: 'remark_added',
        entityType: 'lead',
        entityName: `${result.transferredCount} Lead(s) → ${toExec}`,
        summaryText: `Transferred ${result.transferredCount} lead(s) to ${toExec} (${reasonClean})`,
      }).catch(() => {});
      return result;
    },
    [isDemoMode, actorName, refreshLeads],
  );

  const addDemandedMolecule = useCallback(
    async (leadId: string, molecule: string) => {
      const clean = molecule.trim();
      if (!clean) return;
      const target = leads.find((l) => l.id === leadId);
      if (!target) return;
      const exists = (target.demandedMolecules || []).some(
        (m) => m.toLowerCase() === clean.toLowerCase(),
      );
      if (exists) return;
      const nextList = [...(target.demandedMolecules || []), clean];

      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId ? { ...l, demandedMolecules: nextList, updatedAt: new Date().toISOString() } : l,
          ),
        );
        return;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, { demandedMolecules: nextList });
      setLeads((prev) =>
        prev.map((l) => (l.id === leadId ? { ...updated, demandedMolecules: nextList } : l)),
      );
    },
    [leads, isDemoMode],
  );

  const removeDemandedMolecule = useCallback(
    async (leadId: string, molecule: string) => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) return;
      const nextList = (target.demandedMolecules || []).filter((m) => m !== molecule);

      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId ? { ...l, demandedMolecules: nextList, updatedAt: new Date().toISOString() } : l,
          ),
        );
        return;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, { demandedMolecules: nextList });
      setLeads((prev) =>
        prev.map((l) => (l.id === leadId ? { ...updated, demandedMolecules: nextList } : l)),
      );
    },
    [leads, isDemoMode],
  );

  const updateLeadDemandNotes = useCallback(
    async (leadId: string, demandNotes: string) => {
      const clean = demandNotes.trim() || null;
      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId ? { ...l, demandNotes: clean, updatedAt: new Date().toISOString() } : l,
          ),
        );
        return;
      }
      const updated = await leadsApi.updateLeadInDb(leadId, { demandNotes: clean });
      setLeads((prev) =>
        prev.map((l) => (l.id === leadId ? { ...updated, demandNotes: clean } : l)),
      );
    },
    [isDemoMode],
  );

  const updateLeadDetails = useCallback(
    async (
      leadId: string,
      patch: Partial<{
        firmName: string;
        contactPerson: string;
        phoneNormalized: string;
        alternatePhone: string | null;
        cityTown: string | null;
        district: string;
        state: string;
        interestedSegments: string[];
        licenseReadiness: Lead['licenseReadiness'];
        expectedFirstOrderValue: number;
        source: Lead['source'];
        businessProfile: Lead['businessProfile'];
      }>,
    ): Promise<Lead> => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) throw new Error('Lead not found');
      const nowIso = new Date().toISOString();
      const merged: Lead = {
        ...target,
        ...patch,
        updatedAt: nowIso,
      };
      if (isDemoMode) {
        setLeads((prev) => prev.map((l) => (l.id === leadId ? merged : l)));
        return merged;
      }
      const updated = await leadsApi.updateLeadInDb(leadId, patch);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...updated, ...patch } : l)));
      return { ...updated, ...patch };
    },
    [leads, isDemoMode],
  );

  const createPitchAsset = useCallback(
    async (input: {
      assetType: PitchAssetType;
      title: string;
      description: string;
      badgeTag: string;
      whatsappSnippet: string;
      isActive?: boolean;
    }): Promise<CompanyPitchAsset> => {
      const sameType = companyPitchAssets.filter((a) => a.assetType === input.assetType);
      const nextOrder = sameType.length > 0 ? Math.max(...sameType.map((a) => a.sortOrder)) + 1 : 1;
      const nowIso = new Date().toISOString();

      if (isDemoMode) {
        const created: CompanyPitchAsset = {
          id: `demo-asset-${Date.now()}`,
          assetType: input.assetType,
          title: input.title.trim(),
          description: input.description.trim(),
          badgeTag: input.badgeTag.trim(),
          whatsappSnippet: input.whatsappSnippet.trim() || `• *${input.title.trim()}*`,
          sortOrder: nextOrder,
          isActive: input.isActive ?? true,
          isDemo: true,
          updatedBy: actorName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setCompanyPitchAssets((prev) => [...prev, created]);
        return created;
      }

      const created = await leadsApi.createCompanyPitchAssetInDb({
        assetType: input.assetType,
        title: input.title,
        description: input.description,
        badgeTag: input.badgeTag,
        whatsappSnippet: input.whatsappSnippet,
        sortOrder: nextOrder,
        isActive: input.isActive ?? true,
        isDemo: false,
        updatedBy: actorName,
      });
      setCompanyPitchAssets((prev) => [...prev, created]);
      return created;
    },
    [companyPitchAssets, isDemoMode, actorName],
  );

  const updatePitchAsset = useCallback(
    async (
      id: string,
      patch: Partial<{
        assetType: PitchAssetType;
        title: string;
        description: string;
        badgeTag: string;
        whatsappSnippet: string;
        sortOrder: number;
        isActive: boolean;
      }>,
    ) => {
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        setCompanyPitchAssets((prev) =>
          prev.map((a) =>
            a.id === id ? { ...a, ...patch, updatedBy: actorName, updatedAt: nowIso } : a,
          ),
        );
        return;
      }
      const updated = await leadsApi.updateCompanyPitchAssetInDb(id, {
        ...patch,
        updatedBy: actorName,
      });
      setCompanyPitchAssets((prev) => prev.map((a) => (a.id === id ? updated : a)));
    },
    [isDemoMode, actorName],
  );

  const reorderPitchAsset = useCallback(
    async (id: string, direction: 'up' | 'down') => {
      const target = companyPitchAssets.find((a) => a.id === id);
      if (!target) return;
      const siblings = companyPitchAssets
        .filter((a) => a.assetType === target.assetType)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const idx = siblings.findIndex((a) => a.id === id);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;
      const other = siblings[swapIdx];

      if (isDemoMode) {
        setCompanyPitchAssets((prev) =>
          prev.map((a) => {
            if (a.id === target.id) return { ...a, sortOrder: other.sortOrder };
            if (a.id === other.id) return { ...a, sortOrder: target.sortOrder };
            return a;
          }),
        );
        return;
      }

      await Promise.all([
        leadsApi.updateCompanyPitchAssetInDb(target.id, {
          sortOrder: other.sortOrder,
          updatedBy: actorName,
        }),
        leadsApi.updateCompanyPitchAssetInDb(other.id, {
          sortOrder: target.sortOrder,
          updatedBy: actorName,
        }),
      ]);
      setCompanyPitchAssets((prev) =>
        prev.map((a) => {
          if (a.id === target.id) return { ...a, sortOrder: other.sortOrder };
          if (a.id === other.id) return { ...a, sortOrder: target.sortOrder };
          return a;
        }),
      );
    },
    [companyPitchAssets, isDemoMode, actorName],
  );

  const deletePitchAsset = useCallback(
    async (id: string) => {
      if (isDemoMode) {
        setCompanyPitchAssets((prev) => prev.filter((a) => a.id !== id));
        return;
      }
      await leadsApi.deleteCompanyPitchAssetInDb(id);
      setCompanyPitchAssets((prev) => prev.filter((a) => a.id !== id));
    },
    [isDemoMode],
  );

  const enrollLeadsInSequence = useCallback(
    async (leadIds: string[], sequenceId: string) => {
      if (leadIds.length === 0) return;
      const seq = sequences.find((s) => s.id === sequenceId);
      const nextAction = seq?.steps?.[0]?.title || 'Sequence Step 1';
      if (isDemoMode) {
        const idSet = new Set(leadIds);
        setLeads((prev) =>
          prev.map((l) =>
            idSet.has(l.id) && l.stage !== 'Converted'
              ? {
                  ...l,
                  sequenceId,
                  sequenceStep: 1,
                  nextBestAction: nextAction,
                  updatedAt: new Date().toISOString(),
                }
              : l,
          ),
        );
        return;
      }
      await Promise.all(
        leadIds.map((id) =>
          leadsApi.updateLeadInDb(id, {
            sequenceId,
            sequenceStep: 1,
            nextBestAction: nextAction,
          }),
        ),
      );
      setLeads((prev) =>
        prev.map((l) =>
          leadIds.includes(l.id) && l.stage !== 'Converted'
            ? { ...l, sequenceId, sequenceStep: 1, nextBestAction: nextAction }
            : l,
        ),
      );
    },
    [sequences, isDemoMode],
  );

  const advanceLeadSequenceStep = useCallback(
    async (leadId: string) => {
      const target = leads.find((l) => l.id === leadId);
      if (!target || !target.sequenceId) return;
      const seq = sequences.find((s) => s.id === target.sequenceId);
      const total = seq?.steps?.length || 5;
      const curStepIdx = Math.max(1, target.sequenceStep || 1);
      const curStepObj = seq?.steps?.find((s) => s.step === curStepIdx);
      const nextStep = Math.min(total, curStepIdx + 1);
      const stepObj = seq?.steps?.find((s) => s.step === nextStep);
      const nextAction = stepObj?.title || `Step ${nextStep} of ${total}`;

      // Phase 9F: Auto-compute exact-time follow-up when advancing to next step
      let nextFollowupIso: string | undefined;
      if (stepObj && curStepObj && nextStep > curStepIdx) {
        const deltaDays = Math.max(0, (stepObj.day ?? 0) - (curStepObj.day ?? 0));
        const dt = new Date();
        if (deltaDays === 0) {
          dt.setTime(dt.getTime() + 2 * 60 * 60_000);
          dt.setSeconds(0, 0);
        } else {
          dt.setDate(dt.getDate() + deltaDays);
          dt.setHours(11, 0, 0, 0);
        }
        nextFollowupIso = dt.toISOString();
      }

      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId
              ? {
                  ...l,
                  sequenceStep: nextStep,
                  nextBestAction: nextAction,
                  ...(nextFollowupIso ? { nextFollowupAt: nextFollowupIso } : {}),
                  updatedAt: new Date().toISOString(),
                }
              : l,
          ),
        );
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('madrosc:schedule-updated'));
        }
        return;
      }
      const updated = await leadsApi.updateLeadInDb(leadId, {
        sequenceStep: nextStep,
        nextBestAction: nextAction,
        ...(nextFollowupIso ? { nextFollowupAt: nextFollowupIso } : {}),
      });
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('madrosc:schedule-updated'));
      }
    },
    [leads, sequences, isDemoMode],
  );

  const unenrollLeadFromSequence = useCallback(
    async (leadId: string) => {
      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId
              ? { ...l, sequenceId: null, sequenceStep: 0, updatedAt: new Date().toISOString() }
              : l,
          ),
        );
        return;
      }
      const updated = await leadsApi.updateLeadInDb(leadId, {
        sequenceId: null,
        sequenceStep: 0,
      });
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
    },
    [isDemoMode],
  );

  const createSequence = useCallback(
    async (input: {
      name: string;
      targetProfile: string;
      steps: AcquisitionSequence['steps'];
    }): Promise<AcquisitionSequence> => {
      if (isDemoMode) {
        const created: AcquisitionSequence = {
          id: `demo-seq-${Date.now()}`,
          name: input.name.trim(),
          targetProfile: input.targetProfile.trim(),
          steps: input.steps,
          isActive: true,
          isDemo: true,
          createdAt: new Date().toISOString(),
        };
        setSequences((prev) => [...prev, created]);
        return created;
      }
      const created = await leadsApi.createAcquisitionSequenceInDb({
        ...input,
        isDemo: false,
      });
      setSequences((prev) => [...prev, created]);
      return created;
    },
    [isDemoMode],
  );

  const upsertChannelSpend = useCallback(
    async (monthKey: string, source: LeadSource, spendAmount: number) => {
      if (isDemoMode) {
        setChannelSpend((prev) => {
          const idx = prev.findIndex((c) => c.monthKey === monthKey && c.source === source);
          if (idx >= 0) {
            return prev.map((c, i) => (i === idx ? { ...c, spendAmount } : c));
          }
          return [
            ...prev,
            {
              id: `demo-sp-${Date.now()}`,
              monthKey,
              source,
              spendAmount,
              isDemo: true,
            },
          ];
        });
        return;
      }
      const saved = await leadsApi.upsertChannelSpendInDb({
        monthKey,
        source,
        spendAmount,
        isDemo: false,
      });
      setChannelSpend((prev) => {
        const idx = prev.findIndex((c) => c.monthKey === monthKey && c.source === source);
        if (idx >= 0) return prev.map((c, i) => (i === idx ? saved : c));
        return [...prev, saved];
      });
    },
    [isDemoMode],
  );

  const logLeadCall = useCallback(
    async (params: {
      leadId: string;
      outcome: string;
      notes: string;
      nextFollowupAt?: string | null;
      nextStage?: LeadStage;
      durationSeconds?: number;
      isConnected?: boolean;
      lostReason?: LeadLostReason | null;
      deadReasonCategory?: DeadReasonCategory | null;
      deadReasonCode?: DeadReasonCode | null;
      deadNote?: string | null;
    }) => {
      const target = leads.find((l) => l.id === params.leadId);
      if (!target || target.stage === 'Converted') return;

      const nowIso = new Date().toISOString();
      const firstContactedAt = target.firstContactedAt || nowIso;
      const elapsedMins = Math.round(
        (new Date(firstContactedAt).getTime() - new Date(target.createdAt).getTime()) / 60_000,
      );
      const connected =
        params.isConnected !== undefined ? params.isConnected : isConnectedDisposition(params.outcome);
      const durationSeconds = Math.max(0, Math.round(params.durationSeconds || 0));
      const nextAttempts = (target.callAttempts || 0) + 1;
      const nextConnected = (target.callsConnected || 0) + (connected ? 1 : 0);
      const nextReadiness = computeNextReadinessScore(target, params.outcome);

      let resolvedStage = params.nextStage;
      if (!resolvedStage) {
        if (
          params.outcome === 'Wrong Number / Not Interested / Lost' ||
          params.outcome === 'Not Qualified / Lost'
        ) {
          resolvedStage = 'Lost';
        } else if (
          (params.outcome === 'Price List / Proforma Requested' ||
            params.outcome === 'Connected — Price List / Proforma' ||
            params.outcome === 'Connected — Price List Sent') &&
          target.stage === 'New'
        ) {
          resolvedStage = 'Price List / Sample Kit Sent';
        } else if (target.stage === 'New' && connected) {
          resolvedStage = 'Qualified';
        } else {
          resolvedStage = target.stage;
        }
      }

      const resolvedDead =
        resolvedStage === 'Lost'
          ? resolveDeadReasonFromLegacy(
              params.lostReason || target.lostReason,
              params.deadReasonCategory,
              params.deadReasonCode,
            )
          : null;
      const deadSpec = resolvedDead ? getDeadReasonMeta(resolvedDead.code, resolvedDead.category) : null;
      const resolvedLostReason =
        resolvedStage === 'Lost'
          ? ((params.lostReason || deadSpec?.legacyLostReason || 'Other') as LeadLostReason)
          : target.lostReason ?? null;

      const resolvedFollowup =
        resolvedStage === 'Lost'
          ? null
          : params.nextFollowupAt !== undefined
          ? params.nextFollowupAt
          : params.outcome.startsWith('Busy')
          ? new Date(Date.now() + 2 * 3_600_000).toISOString()
          : target.nextFollowupAt;

      // Phase 9F: Auto-stop sequence on Lost/Converted/DND, or auto-advance if on a Call step
      let nextSeqId: string | null | undefined = target.sequenceId;
      let nextSeqStep: number | undefined = target.sequenceStep;
      let nextBestAction: string | null | undefined = target.nextBestAction;
      if (target.sequenceId) {
        if (resolvedStage === 'Lost' || resolvedStage === 'Converted' || target.doNotDisturb) {
          nextSeqId = null;
          nextSeqStep = 0;
        } else {
          const seq = sequences.find((s) => s.id === target.sequenceId);
          const curIdx = Math.max(1, target.sequenceStep || 1);
          const curStep = seq?.steps?.find((s) => s.step === curIdx);
          if (seq && curStep?.channel === 'Call' && curIdx < seq.steps.length) {
            nextSeqStep = curIdx + 1;
            const upcoming = seq.steps.find((s) => s.step === nextSeqStep);
            if (upcoming) nextBestAction = upcoming.title;
          }
        }
      }

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          firstContactedAt,
          slaBreached: target.firstContactedAt ? target.slaBreached : elapsedMins > 15,
          nextFollowupAt: resolvedFollowup,
          stage: resolvedStage,
          lostReason: resolvedLostReason,
          deadReasonCategory: resolvedStage === 'Lost' ? resolvedDead?.category || null : target.deadReasonCategory,
          deadReasonCode: resolvedStage === 'Lost' ? resolvedDead?.code || null : target.deadReasonCode,
          deadNote: resolvedStage === 'Lost' ? (params.deadNote ?? target.deadNote ?? null) : target.deadNote,
          markedDeadAt: resolvedStage === 'Lost' ? nowIso : target.markedDeadAt,
          callAttempts: nextAttempts,
          callsConnected: nextConnected,
          lastCallDisposition: params.outcome,
          readinessScore: nextReadiness,
          sequenceId: nextSeqId,
          sequenceStep: nextSeqStep ?? target.sequenceStep,
          nextBestAction: nextBestAction ?? target.nextBestAction,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType: 'Call',
          outcome: params.outcome,
          notes: params.notes,
          performedBy: actorName,
          durationSeconds,
          isConnected: connected,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return;
      }

      const updated = await leadsApi.updateLeadInDb(target.id, {
        firstContactedAt,
        slaBreached: target.firstContactedAt ? target.slaBreached : elapsedMins > 15,
        nextFollowupAt: resolvedFollowup,
        stage: resolvedStage,
        ...(resolvedStage === 'Lost'
          ? {
              lostReason: resolvedLostReason,
              deadReasonCategory: resolvedDead?.category || 'legacy_uncategorized',
              deadReasonCode: resolvedDead?.code || 'legacy_uncategorized',
              deadNote: params.deadNote?.trim() || null,
              markedDeadAt: nowIso,
            }
          : {}),
        callAttempts: nextAttempts,
        callsConnected: nextConnected,
        lastCallDisposition: params.outcome,
        readinessScore: nextReadiness,
        ...(target.sequenceId ? { sequenceId: nextSeqId, sequenceStep: nextSeqStep, nextBestAction } : {}),
      });
      const act = await leadsApi.logLeadActivityInDb({
        leadId: target.id,
        activityType: 'Call',
        outcome: params.outcome,
        notes: params.notes,
        performedBy: actorName,
        durationSeconds,
        isConnected: connected,
        isDemo: false,
      });
      setLeads((prev) =>
        prev.map((l) =>
          l.id === target.id
            ? {
                ...updated,
                callAttempts: nextAttempts,
                callsConnected: nextConnected,
                lastCallDisposition: params.outcome,
                readinessScore: nextReadiness,
                ...(target.sequenceId
                  ? {
                      sequenceId: nextSeqId,
                      sequenceStep: nextSeqStep ?? target.sequenceStep,
                      nextBestAction: nextBestAction ?? target.nextBestAction,
                    }
                  : {}),
              }
            : l,
        ),
      );
      setLeadActivities((prev) => [act, ...prev]);
    },
    [leads, sequences, isDemoMode, actorName],
  );

  const logLeadWhatsApp = useCallback(
    async (params: {
      leadId: string;
      templateName: string;
      renderedBody: string;
      activityType?: 'WhatsApp Pitch' | 'Price List Shared';
      outcome?: string;
    }) => {
      const target = leads.find((l) => l.id === params.leadId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const firstContactedAt = target.firstContactedAt || nowIso;
      const activityType = params.activityType || 'WhatsApp Pitch';
      const nextStage =
        target.stage === 'New' || target.stage === 'Qualified'
          ? activityType === 'Price List Shared'
            ? 'Price List / Sample Kit Sent'
            : target.stage
          : target.stage;

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          firstContactedAt,
          stage: target.stage === 'Converted' ? 'Converted' : nextStage,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType,
          outcome: params.outcome || params.templateName,
          notes: params.renderedBody.slice(0, 220),
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return;
      }

      if (target.stage !== 'Converted') {
        const updated = await leadsApi.updateLeadInDb(target.id, {
          firstContactedAt,
          stage: nextStage,
        });
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
      }
      const act = await leadsApi.logLeadActivityInDb({
        leadId: target.id,
        activityType,
        outcome: params.outcome || params.templateName,
        notes: params.renderedBody.slice(0, 220),
        performedBy: actorName,
        isDemo: false,
      });
      setLeadActivities((prev) => [act, ...prev]);
      void logCrmActivity({
        userName: actorName,
        workspace: 'leads_acquisition',
        actionType: 'whatsapp_sent',
        entityType: 'lead',
        entityId: target.id,
        entityName: target.firmName,
        districtState: [target.district, target.state].filter(Boolean).join(', ') || null,
        outcome: params.outcome || params.templateName,
        summaryText: params.renderedBody.slice(0, 220),
        metadata: { remark_length: params.renderedBody.length },
      });
    },
    [leads, isDemoMode, actorName],
  );

  const reserveLeadMonopoly = useCallback(
    async (leadId: string, hours = 72): Promise<Lead> => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) throw new Error('Lead not found');
      if (target.stage === 'Converted') throw new Error('Lead already converted.');

      const avail = getDistrictAvailability(target.state, target.district);
      if (avail?.availabilityStatus === 'Locked') {
        throw new Error(
          `District Locked: ${avail.lockedByName} already holds active Monopoly rights in ${target.district}, ${target.state}.`,
        );
      }
      if (
        avail?.availabilityStatus === 'Monopoly Reserved' &&
        avail.lockedByName &&
        avail.lockedByName !== target.firmName
      ) {
        throw new Error(
          `Already Soft-Locked: ${avail.lockedByName} (${avail.assignedTo}) holds ${target.district}, ${target.state} until ${
            avail.reservedUntil ? new Date(avail.reservedUntil).toLocaleString('en-IN') : 'expiry'
          }.`,
        );
      }

      const reservedUntil = new Date(Date.now() + hours * 3_600_000).toISOString();
      const nowIso = new Date().toISOString();

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          stage: 'Monopoly Reserved',
          territoryLockType: 'Monopoly',
          monopolyReservedUntil: reservedUntil,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType: 'Monopoly Reserved',
          outcome: `${hours}h Soft Lock`,
          notes: `Reserved exclusive Monopoly hold on ${target.district}, ${target.state} for ${hours} hours.`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return updated;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, {
        stage: 'Monopoly Reserved',
        territoryLockType: 'Monopoly',
        monopolyReservedUntil: reservedUntil,
      });
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId,
          activityType: 'Monopoly Reserved',
          outcome: `${hours}h Soft Lock`,
          notes: `Reserved exclusive Monopoly hold on ${target.district}, ${target.state} for ${hours} hours.`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return updated;
    },
    [leads, getDistrictAvailability, isDemoMode, actorName],
  );

  const releaseLeadMonopoly = useCallback(
    async (leadId: string): Promise<Lead> => {
      return updateLeadStage(leadId, 'Pitching & Negotiation');
    },
    [updateLeadStage],
  );

  const dispatchSampleKit = useCallback(
    async (params: {
      leadId: string;
      kitType: LeadKitType;
      courierPartner: string;
      awbNumber?: string;
      dispatchDate?: string;
    }): Promise<LeadSampleDispatch> => {
      const target = leads.find((l) => l.id === params.leadId);
      const nowIso = new Date().toISOString();
      const dispatchDate = params.dispatchDate || nowIso.slice(0, 10);

      if (isDemoMode) {
        const created: LeadSampleDispatch = {
          id: `demo-sd-${Date.now()}`,
          leadId: params.leadId,
          kitType: params.kitType,
          courierPartner: params.courierPartner,
          awbNumber: params.awbNumber?.trim() || null,
          dispatchDate,
          deliveryStatus: 'Packed',
          isDemo: true,
          createdAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: params.leadId,
          activityType: 'Sample Kit Dispatched',
          outcome: `${params.courierPartner} · ${params.awbNumber || 'AWB Pending'}`,
          notes: `Dispatched ${params.kitType} via ${params.courierPartner}.`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setSampleDispatches((prev) => [created, ...prev]);
        setLeadActivities((prev) => [act, ...prev]);
        if (target && (target.stage === 'New' || target.stage === 'Qualified')) {
          setLeads((prev) =>
            prev.map((l) =>
              l.id === target.id
                ? { ...l, stage: 'Price List / Sample Kit Sent', updatedAt: nowIso }
                : l,
            ),
          );
        }
        return created;
      }

      const created = await leadsApi.createSampleDispatchInDb({
        ...params,
        dispatchDate,
        isDemo: false,
      });
      if (target && (target.stage === 'New' || target.stage === 'Qualified')) {
        const updated = await leadsApi.updateLeadInDb(target.id, {
          stage: 'Price List / Sample Kit Sent',
        });
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
      }
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId: params.leadId,
          activityType: 'Sample Kit Dispatched',
          outcome: `${params.courierPartner} · ${params.awbNumber || 'AWB Pending'}`,
          notes: `Dispatched ${params.kitType} via ${params.courierPartner}.`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setSampleDispatches((prev) => [created, ...prev]);
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return created;
    },
    [leads, isDemoMode, actorName],
  );

  const updateSampleDispatchStatus = useCallback(
    async (dispatchId: string, status: LeadDeliveryStatus) => {
      if (isDemoMode) {
        setSampleDispatches((prev) =>
          prev.map((d) => (d.id === dispatchId ? { ...d, deliveryStatus: status } : d)),
        );
        return;
      }
      const updated = await leadsApi.updateSampleDispatchStatusInDb(dispatchId, status);
      setSampleDispatches((prev) => prev.map((d) => (d.id === dispatchId ? updated : d)));
    },
    [isDemoMode],
  );

  const convertLeadToClient = useCallback(
    async (payload: ConvertLeadPayload) => {
      const target = leads.find((l) => l.id === payload.leadId);
      if (!target) throw new Error('Lead not found');
      if (target.stage === 'Converted') throw new Error('Lead is already converted.');

      const isSuperAdmin = enterpriseRole === 'super_admin';
      if (payload.adminOverride && !isSuperAdmin) {
        throw new Error('Only Super Admin can override statutory GSTIN/DL compliance gates.');
      }

      if (isDemoMode) {
        const matched = matchMasterStateAndDistrict(payload.state, payload.district);
        const finalState = matched.state || payload.state;
        const finalDist = matched.district || payload.district;
        const avail = getDistrictAvailability(finalState, finalDist);
        if (payload.territoryLockType === 'Monopoly' && avail?.availabilityStatus === 'Locked') {
          throw new Error(
            `Territory conflict: ${avail.lockedByName} already holds Monopoly rights in ${finalDist}, ${finalState}.`,
          );
        }

        let tags = upsertStructuredTag([], 'Owner:', payload.allocatedCrmExecutive);
        tags = upsertStructuredTag(tags, 'CreditLimit:', String(payload.creditLimit || 300000));
        tags = upsertStructuredTag(tags, 'CreditDays:', String(payload.creditDays || 30));
        tags = upsertStructuredTag(tags, 'Source:', target.source);
        tags = upsertStructuredTag(tags, 'LeadCode:', target.leadCode);
        tags = upsertStructuredTag(tags, 'NewPartnerHandover:', new Date().toISOString().slice(0, 10));
        if (payload.gstin) tags = upsertStructuredTag(tags, 'GSTIN:', normalizeGstinCode(payload.gstin));
        if (payload.dl20bNumber) tags = upsertStructuredTag(tags, 'DL20BNo:', payload.dl20bNumber);
        if (payload.dl20bExpiry) tags = upsertStructuredTag(tags, 'DL20B:', payload.dl20bExpiry);
        if (payload.dl21bNumber) tags = upsertStructuredTag(tags, 'DL21BNo:', payload.dl21bNumber);
        if (payload.dl21bExpiry) tags = upsertStructuredTag(tags, 'DL21B:', payload.dl21bExpiry);

        const newCustomer = await addCustomer({
          firmName: target.firmName,
          personName: target.contactPerson,
          email: target.email || undefined,
          contact: target.phoneNormalized,
          alternateContact: target.alternatePhone || undefined,
          state: finalState,
          district: finalDist,
          city: target.cityTown || finalDist,
          gstin: payload.gstin ? normalizeGstinCode(payload.gstin) : undefined,
          dl20bExpiry: payload.dl20bExpiry || undefined,
          dl21bExpiry: payload.dl21bExpiry || undefined,
          dlExpiryDate: payload.dl20bExpiry || payload.dl21bExpiry || undefined,
          agreementSigned: true,
          agreementStatus: 'Signed',
          coveredDivisions: target.interestedSegments,
          monthlyPotential: target.expectedFirstOrderValue,
          preferredPaymentMode: payload.paymentTerms || 'NEFT',
          tier: 'Bronze',
          monopolyStatus: payload.territoryLockType,
          tags,
        });

        await addTask({
          customerId: newCustomer.id,
          customerName: newCustomer.firmName,
          task: `[TaskType:General Follow-Up | Priority:High | Exec:${payload.allocatedCrmExecutive}] New Partner Onboarded — Welcome Call & First Order Setup (${finalDist}, ${finalState})`,
          dueDate: new Date(Date.now() + 4 * 3_600_000).toISOString(),
          taskType: 'General Follow-Up',
          priority: 'High',
          assignedExecutive: payload.allocatedCrmExecutive,
        });

        const nowIso = new Date().toISOString();
        const convertedLead: Lead = {
          ...target,
          stage: 'Converted',
          state: finalState,
          district: finalDist,
          territoryLockType: payload.territoryLockType,
          monopolyReservedUntil: null,
          gstin: payload.gstin ? normalizeGstinCode(payload.gstin) : target.gstin,
          dl20bNumber: payload.dl20bNumber || target.dl20bNumber,
          dl20bExpiry: payload.dl20bExpiry || target.dl20bExpiry,
          dl21bNumber: payload.dl21bNumber || target.dl21bNumber,
          dl21bExpiry: payload.dl21bExpiry || target.dl21bExpiry,
          licenseReadiness:
            payload.gstin && payload.dl20bNumber && payload.dl21bNumber
              ? 'Verified 20B/21B + GST'
              : target.licenseReadiness,
          convertedClientId: newCustomer.id,
          convertedAt: nowIso,
          convertedBy: target.assignedTo || actorName,
          allocatedCrmExecutive: payload.allocatedCrmExecutive,
          updatedAt: nowIso,
        };

        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType: 'Stage Change',
          outcome: 'Converted',
          notes: `Converted by ${convertedLead.convertedBy} and handed over to Partner CRM Executive ${payload.allocatedCrmExecutive} (${payload.territoryLockType} in ${finalDist}, ${finalState}).`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };

        setLeads((prev) => prev.map((l) => (l.id === target.id ? convertedLead : l)));
        setLeadActivities((prev) => [act, ...prev]);

        return {
          success: true,
          clientId: newCustomer.id,
          leadId: target.id,
          allocatedCrmExecutive: payload.allocatedCrmExecutive,
        };
      }

      const res = await leadsApi.convertLeadToClientInDb(
        payload,
        user?.email || undefined,
        actorName,
        target.assignedTo || actorName,
      );
      await refreshLeads();
      retryLoadData();
      return res;
    },
    [
      leads,
      enterpriseRole,
      isDemoMode,
      getDistrictAvailability,
      addCustomer,
      addTask,
      actorName,
      user?.email,
      refreshLeads,
      retryLoadData,
    ],
  );

  const mergeDuplicateLead = useCallback(
    async (params: {
      existingLeadId: string;
      newMolecules: string[];
      newSource?: string;
      newNotes?: string;
      reactivateDead?: boolean;
    }): Promise<Lead> => {
      const target = leads.find((l) => l.id === params.existingLeadId);
      if (!target) throw new Error('Existing lead not found');
      if (target.stage === 'Converted') throw new Error('Lead is already an active Partner CRM client.');

      const nowIso = new Date().toISOString();
      const nextFollowup = new Date(Date.now() + 15 * 60_000).toISOString();
      const isDeadTarget = target.stage === 'Lost';
      const shouldWakeDead = isDeadTarget && Boolean(params.reactivateDead);

      if (isDemoMode) {
        const mergedMols = Array.from(
          new Set([
            ...(target.demandedMolecules || []),
            ...(params.newMolecules || []).map((m) => m.trim()).filter(Boolean),
          ]),
        );
        const mergedNotes = params.newNotes?.trim()
          ? target.demandNotes
            ? `${target.demandNotes}\n[Re-Inquiry] ${params.newNotes.trim()}`
            : params.newNotes.trim()
          : target.demandNotes;
        const nextScore = Math.min(100, (target.readinessScore || 50) + 10);
        const istTime = formatIstTimestamp(nowIso);
        const updated: Lead = {
          ...target,
          stage: shouldWakeDead ? 'Qualified' : target.stage,
          lostReason: shouldWakeDead ? null : target.lostReason,
          deadReasonCategory: shouldWakeDead ? null : target.deadReasonCategory,
          deadReasonCode: shouldWakeDead ? null : target.deadReasonCode,
          deadNote: shouldWakeDead ? null : target.deadNote,
          markedDeadAt: shouldWakeDead ? null : target.markedDeadAt,
          reactivatedAt: shouldWakeDead ? nowIso : target.reactivatedAt,
          reactivatedBy: shouldWakeDead ? actorName : target.reactivatedBy,
          pendingReinquiryAlert: isDeadTarget && !shouldWakeDead,
          pendingReinquiryNote:
            isDeadTarget && !shouldWakeDead
              ? `Re-inquiry via ${params.newSource || target.source} on ${istTime} (kept Dead in Vault)`
              : null,
          demandedMolecules: mergedMols,
          demandNotes: mergedNotes,
          readinessScore: nextScore,
          nextFollowupAt: isDeadTarget && !shouldWakeDead ? null : nextFollowup,
          slaBreached: isDeadTarget && !shouldWakeDead ? target.slaBreached : false,
          nextBestAction:
            isDeadTarget && !shouldWakeDead
              ? 'DEAD LEAD RE-INQUIRY ALERT: Review in Dead Vault before calling'
              : `HOT RE-INQUIRY (${params.newSource || target.source}): Call within 15m SLA`,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType: 'Re-Inquiry Merged',
          outcome: params.newSource || 'Duplicate Inquiry',
          notes:
            isDeadTarget && !shouldWakeDead
              ? `Dead-Lead Re-Inquiry logged (${params.newSource || target.source}) on ${istTime}. Kept Dead in Vault to protect Call Loop.`
              : shouldWakeDead
                ? `Merged repeat inquiry & explicitly Reactivated from Dead Vault by ${actorName} on ${istTime}.`
                : `Merged repeat inquiry. Added molecules: ${params.newMolecules.join(', ') || 'None'}. Readiness bumped to ${nextScore}/100; 15m SLA reset.`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return updated;
      }

      const updated = await leadsApi.mergeDuplicateLeadInDb({
        existingLeadId: params.existingLeadId,
        newMolecules: params.newMolecules,
        newSource: params.newSource,
        newNotes: params.newNotes,
        performedBy: actorName,
        reactivateDead: params.reactivateDead,
      });
      await refreshLeads();
      return updated;
    },
    [leads, isDemoMode, actorName, refreshLeads],
  );

  const toggleLeadDndOptOut = useCallback(
    async (leadId: string, doNotDisturb: boolean, optOutReason?: string | null): Promise<Lead> => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) throw new Error('Lead not found');
      const nowIso = new Date().toISOString();
      const reason = doNotDisturb
        ? optOutReason?.trim() || 'Marked Do Not Disturb / WhatsApp Opt-Out per DPDP policy'
        : null;

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          doNotDisturb,
          whatsappOptIn: !doNotDisturb,
          optOutReason: reason,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId,
          activityType: 'Note',
          outcome: doNotDisturb ? 'DPDP Opt-Out / DND' : 'DPDP Opt-In Restored',
          notes: reason || 'Prospect WhatsApp Opt-In restored.',
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return updated;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, {
        doNotDisturb,
        whatsappOptIn: !doNotDisturb,
        optOutReason: reason,
      });
      await leadsApi
        .logLeadActivityInDb({
          leadId,
          activityType: 'Note',
          outcome: doNotDisturb ? 'DPDP Opt-Out / DND' : 'DPDP Opt-In Restored',
          notes: reason || 'Prospect WhatsApp Opt-In restored.',
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      return updated;
    },
    [leads, isDemoMode, actorName],
  );

  const createBattlecard = useCallback(
    async (input: {
      category: BattlecardCategory;
      objectionTrigger: string;
      counterTalkingPoints: string[];
      commercialProof: string;
      whatsappProofSnippet: string;
      isActive?: boolean;
    }): Promise<AcquisitionBattlecard> => {
      const nextOrder =
        battlecards.length > 0 ? Math.max(...battlecards.map((b) => b.sortOrder)) + 1 : 1;
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        const created: AcquisitionBattlecard = {
          id: `demo-bc-${Date.now()}`,
          category: input.category,
          objectionTrigger: input.objectionTrigger.trim(),
          counterTalkingPoints: input.counterTalkingPoints,
          commercialProof: input.commercialProof.trim(),
          whatsappProofSnippet: input.whatsappProofSnippet.trim(),
          sortOrder: nextOrder,
          isActive: input.isActive ?? true,
          isDemo: true,
          updatedBy: actorName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setBattlecards((prev) => [...prev, created]);
        return created;
      }
      const created = await leadsApi.createBattlecardInDb({
        ...input,
        sortOrder: nextOrder,
        isActive: input.isActive ?? true,
        isDemo: false,
        updatedBy: actorName,
      });
      setBattlecards((prev) => [...prev, created]);
      return created;
    },
    [battlecards, isDemoMode, actorName],
  );

  const updateBattlecard = useCallback(
    async (
      id: string,
      patch: Partial<{
        category: BattlecardCategory;
        objectionTrigger: string;
        counterTalkingPoints: string[];
        commercialProof: string;
        whatsappProofSnippet: string;
        sortOrder: number;
        isActive: boolean;
      }>,
    ) => {
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        setBattlecards((prev) =>
          prev.map((b) =>
            b.id === id ? { ...b, ...patch, updatedBy: actorName, updatedAt: nowIso } : b,
          ),
        );
        return;
      }
      const updated = await leadsApi.updateBattlecardInDb(id, { ...patch, updatedBy: actorName });
      setBattlecards((prev) => prev.map((b) => (b.id === id ? updated : b)));
    },
    [isDemoMode, actorName],
  );

  const reorderBattlecard = useCallback(
    async (id: string, direction: 'up' | 'down') => {
      const sorted = [...battlecards].sort((a, b) => a.sortOrder - b.sortOrder);
      const idx = sorted.findIndex((b) => b.id === id);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return;
      const target = sorted[idx];
      const other = sorted[swapIdx];

      if (!isDemoMode) {
        await Promise.all([
          leadsApi.updateBattlecardInDb(target.id, { sortOrder: other.sortOrder, updatedBy: actorName }),
          leadsApi.updateBattlecardInDb(other.id, { sortOrder: target.sortOrder, updatedBy: actorName }),
        ]);
      }
      setBattlecards((prev) =>
        prev.map((b) => {
          if (b.id === target.id) return { ...b, sortOrder: other.sortOrder };
          if (b.id === other.id) return { ...b, sortOrder: target.sortOrder };
          return b;
        }),
      );
    },
    [battlecards, isDemoMode, actorName],
  );

  const deleteBattlecard = useCallback(
    async (id: string) => {
      if (!isDemoMode) {
        await leadsApi.deleteBattlecardInDb(id);
      }
      setBattlecards((prev) => prev.filter((b) => b.id !== id));
    },
    [isDemoMode],
  );

  const createCollateral = useCallback(
    async (input: {
      title: string;
      collateralType: CollateralType;
      segment: string;
      fileUrl: string;
      summaryNote: string;
      whatsappCaption: string;
      isActive?: boolean;
    }): Promise<AcquisitionCollateral> => {
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        const created: AcquisitionCollateral = {
          id: `demo-col-${Date.now()}`,
          title: input.title.trim(),
          collateralType: input.collateralType,
          segment: input.segment.trim() || 'All',
          fileUrl: input.fileUrl.trim(),
          summaryNote: input.summaryNote.trim(),
          whatsappCaption: input.whatsappCaption.trim(),
          isActive: input.isActive ?? true,
          isDemo: true,
          createdAt: nowIso,
        };
        setCollaterals((prev) => [created, ...prev]);
        return created;
      }
      const created = await leadsApi.createCollateralInDb({
        ...input,
        isActive: input.isActive ?? true,
        isDemo: false,
      });
      setCollaterals((prev) => [created, ...prev]);
      return created;
    },
    [isDemoMode],
  );

  const updateCollateral = useCallback(
    async (
      id: string,
      patch: Partial<{
        title: string;
        collateralType: CollateralType;
        segment: string;
        fileUrl: string;
        summaryNote: string;
        whatsappCaption: string;
        isActive: boolean;
      }>,
    ) => {
      if (isDemoMode) {
        setCollaterals((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
        return;
      }
      const updated = await leadsApi.updateCollateralInDb(id, patch);
      setCollaterals((prev) => prev.map((c) => (c.id === id ? updated : c)));
    },
    [isDemoMode],
  );

  const deleteCollateral = useCallback(
    async (id: string) => {
      if (!isDemoMode) {
        await leadsApi.deleteCollateralInDb(id);
      }
      setCollaterals((prev) => prev.filter((c) => c.id !== id));
    },
    [isDemoMode],
  );

  const shareCollateralWithLead = useCallback(
    async (params: {
      collateralId: string;
      leadId: string;
      sharedVia: 'WhatsApp' | 'Email' | 'Link Copy';
    }): Promise<{ event: CollateralShareEvent; shareUrl: string }> => {
      const col = collaterals.find((c) => c.id === params.collateralId);
      const lead = leads.find((l) => l.id === params.leadId);
      if (!col || !lead) throw new Error('Collateral or lead not found');

      const token = `${isDemoMode ? 'demo' : 'trk'}-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const shareUrl = `${origin}/share/collateral/${token}`;
      const nowIso = new Date().toISOString();

      if (isDemoMode) {
        const event: CollateralShareEvent = {
          id: `demo-share-${Date.now()}`,
          collateralId: col.id,
          leadId: lead.id,
          sharedBy: actorName,
          sharedVia: params.sharedVia,
          shareToken: token,
          openedAt: null,
          openCount: 0,
          isDemo: true,
          createdAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: lead.id,
          activityType: 'Collateral Shared',
          outcome: `${col.collateralType} (${params.sharedVia})`,
          notes: `Shared "${col.title}" (${shareUrl})`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setCollateralShareEvents((prev) => [event, ...prev]);
        setLeadActivities((prev) => [act, ...prev]);
        return { event, shareUrl };
      }

      const event = await leadsApi.createCollateralShareEventInDb({
        collateralId: col.id,
        leadId: lead.id,
        sharedBy: actorName,
        sharedVia: params.sharedVia,
        shareToken: token,
        isDemo: false,
      });
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId: lead.id,
          activityType: 'Collateral Shared',
          outcome: `${col.collateralType} (${params.sharedVia})`,
          notes: `Shared "${col.title}" (${shareUrl})`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setCollateralShareEvents((prev) => [event, ...prev]);
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return { event, shareUrl };
    },
    [collaterals, leads, isDemoMode, actorName],
  );

  const recordDemoCollateralView = useCallback(
    (token: string): CollateralShareEvent | null => {
      const target = collateralShareEvents.find((e) => e.shareToken === token);
      if (!target) return null;
      const updated: CollateralShareEvent = {
        ...target,
        openedAt: target.openedAt || new Date().toISOString(),
        openCount: (target.openCount || 0) + 1,
      };
      setCollateralShareEvents((prev) =>
        prev.map((e) => (e.shareToken === token ? updated : e)),
      );
      return updated;
    },
    [collateralShareEvents],
  );

  const rescheduleLeadFollowup = useCallback(
    async (leadId: string, nextFollowupAt: string): Promise<Lead> => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) throw new Error('Lead not found');
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        const updated: Lead = { ...target, nextFollowupAt, updatedAt: nowIso };
        setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
        return updated;
      }
      const updated = await leadsApi.updateLeadInDb(leadId, { nextFollowupAt });
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      return updated;
    },
    [leads, isDemoMode],
  );

  const upsertExecutiveTarget = useCallback(
    async (input: {
      monthKey: string;
      executiveName: string;
      targetRevenue: number;
      targetConversions: number;
    }): Promise<AcquisitionTarget> => {
      if (isDemoMode) {
        const nowIso = new Date().toISOString();
        const existing = acquisitionTargets.find(
          (t) => t.monthKey === input.monthKey && t.executiveName === input.executiveName,
        );
        const saved: AcquisitionTarget = {
          id: existing?.id || `demo-tgt-${input.monthKey}-${Date.now()}`,
          monthKey: input.monthKey,
          executiveName: input.executiveName,
          targetRevenue: Math.max(0, Number(input.targetRevenue) || 0),
          targetConversions: Math.max(0, Math.round(Number(input.targetConversions) || 0)),
          isDemo: true,
          updatedAt: nowIso,
        };
        setAcquisitionTargets((prev) => {
          const idx = prev.findIndex(
            (t) => t.monthKey === input.monthKey && t.executiveName === input.executiveName,
          );
          if (idx >= 0) return prev.map((t, i) => (i === idx ? saved : t));
          return [...prev, saved];
        });
        return saved;
      }

      const saved = await leadsApi.upsertAcquisitionTargetInDb({ ...input, isDemo: false });
      setAcquisitionTargets((prev) => {
        const idx = prev.findIndex(
          (t) => t.monthKey === saved.monthKey && t.executiveName === saved.executiveName,
        );
        if (idx >= 0) return prev.map((t, i) => (i === idx ? saved : t));
        return [...prev, saved];
      });
      return saved;
    },
    [isDemoMode, acquisitionTargets],
  );

  const createAcquisitionTask = useCallback(
    async (input: {
      title: string;
      description: string;
      priority: AcquisitionTaskPriority;
      dueAt: string;
      assignedTo: string;
      createdBy?: string;
      entityType?: 'LEAD' | 'CLIENT' | null;
      entityId?: string | null;
      entityName?: string | null;
      entityPhone?: string | null;
    }): Promise<AcquisitionTask> => {
      const creator = input.createdBy || actorName;
      if (isDemoMode) {
        const nowIso = new Date().toISOString();
        const created: AcquisitionTask = {
          id: `demo-task-${Date.now()}`,
          title: input.title.trim(),
          description: input.description.trim(),
          priority: input.priority,
          dueAt: input.dueAt,
          status: 'Pending',
          createdBy: creator,
          assignedTo: input.assignedTo,
          entityType: input.entityType || null,
          entityId: input.entityId || null,
          entityName: input.entityName || null,
          entityPhone: input.entityPhone || null,
          assigneeResponse: null,
          respondedAt: null,
          reminderCount: 0,
          lastRemindedAt: null,
          isDemo: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setAcquisitionTasks((prev) => [created, ...prev]);
        return created;
      }
      const created = await leadsApi.createAcquisitionTaskInDb({
        title: input.title,
        description: input.description,
        priority: input.priority,
        dueAt: input.dueAt,
        createdBy: creator,
        assignedTo: input.assignedTo,
        entityType: input.entityType,
        entityId: input.entityId,
        entityName: input.entityName,
        entityPhone: input.entityPhone,
        isDemo: false,
      });
      setAcquisitionTasks((prev) => [created, ...prev]);
      return created;
    },
    [isDemoMode, actorName],
  );

  const replyOrUpdateAcquisitionTask = useCallback(
    async (params: {
      taskId: string;
      status: AcquisitionTaskStatus;
      assigneeResponse?: string | null;
    }): Promise<AcquisitionTask> => {
      const target = acquisitionTasks.find((t) => t.id === params.taskId);
      if (!target) throw new Error('Task not found');
      const nowIso = new Date().toISOString();
      const hasReply = Boolean(params.assigneeResponse && params.assigneeResponse.trim());
      if (isDemoMode) {
        const updated: AcquisitionTask = {
          ...target,
          status: params.status,
          assigneeResponse:
            params.assigneeResponse !== undefined ? params.assigneeResponse : target.assigneeResponse,
          respondedAt: hasReply ? nowIso : target.respondedAt,
          updatedAt: nowIso,
        };
        setAcquisitionTasks((prev) => prev.map((t) => (t.id === params.taskId ? updated : t)));
        return updated;
      }
      const updated = await leadsApi.updateAcquisitionTaskInDb(params.taskId, {
        status: params.status,
        assigneeResponse: params.assigneeResponse,
        respondedAt: hasReply ? nowIso : target.respondedAt ?? null,
      });
      setAcquisitionTasks((prev) => prev.map((t) => (t.id === params.taskId ? updated : t)));
      return updated;
    },
    [acquisitionTasks, isDemoMode],
  );

  const sendTaskReminder = useCallback(
    async (taskId: string): Promise<AcquisitionTask> => {
      const target = acquisitionTasks.find((t) => t.id === taskId);
      if (!target) throw new Error('Task not found');
      const nowIso = new Date().toISOString();
      const nextCount = (target.reminderCount || 0) + 1;

      if (isDemoMode) {
        const updated: AcquisitionTask = {
          ...target,
          reminderCount: nextCount,
          lastRemindedAt: nowIso,
          updatedAt: nowIso,
        };
        setAcquisitionTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
        if (target.entityType === 'LEAD' && target.entityId) {
          const noteAct: LeadActivity = {
            id: `demo-la-rem-${Date.now()}`,
            leadId: target.entityId,
            activityType: 'Note',
            outcome: `Urgent Reminder #${nextCount} -> ${target.assignedTo}`,
            notes: `Escalation reminder sent for task "${target.title}".`,
            performedBy: actorName,
            isDemo: true,
            createdAt: nowIso,
          };
          setLeadActivities((prev) => [noteAct, ...prev]);
        }
        return updated;
      }

      const updated = await leadsApi.updateAcquisitionTaskInDb(taskId, {
        reminderCount: nextCount,
        lastRemindedAt: nowIso,
      });
      setAcquisitionTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
      if (target.entityType === 'LEAD' && target.entityId) {
        const act = await leadsApi
          .logLeadActivityInDb({
            leadId: target.entityId,
            activityType: 'Note',
            outcome: `Urgent Reminder #${nextCount} -> ${target.assignedTo}`,
            notes: `Escalation reminder sent for task "${target.title}".`,
            performedBy: actorName,
            isDemo: false,
          })
          .catch(() => null);
        if (act) setLeadActivities((prev) => [act, ...prev]);
      }
      return updated;
    },
    [acquisitionTasks, isDemoMode, actorName],
  );

  const searchLeadsAndClients = useCallback(
    async (query: string): Promise<UnifiedSearchPartyResult[]> => {
      const trimmed = query.trim();
      if (!isDemoMode) {
        const rpcRes = await leadsApi.searchLeadsAndClientsInDb(trimmed, false).catch(() => []);
        if (rpcRes.length > 0) return rpcRes;
      }
      const q = trimmed.toLowerCase();
      const digits = trimmed.replace(/\D/g, '');
      const leadMatches: UnifiedSearchPartyResult[] = leads
        .filter((l) => {
          if (l.stage === 'Lost') return false;
          if (!q) return true;
          return (
            l.firmName.toLowerCase().includes(q) ||
            l.contactPerson.toLowerCase().includes(q) ||
            l.leadCode.toLowerCase().includes(q) ||
            (digits.length > 0 && l.phoneNormalized.includes(digits))
          );
        })
        .slice(0, 8)
        .map((l) => ({
          entityType: 'LEAD' as const,
          id: l.id,
          code: l.leadCode,
          firmName: l.firmName,
          contactPerson: l.contactPerson,
          phone: l.phoneNormalized,
          district: l.district || '',
          state: l.state || '',
          stageOrStatus: l.stage,
        }));

      const clientMatches: UnifiedSearchPartyResult[] = customers
        .filter((c) => {
          if (c.tier === 'Dead') return false;
          if (!q) return true;
          const phoneDigits = normalizeIndianPhone(c.contact || '');
          return (
            (c.firmName || '').toLowerCase().includes(q) ||
            (c.personName || '').toLowerCase().includes(q) ||
            (digits.length > 0 && phoneDigits.includes(digits))
          );
        })
        .slice(0, 7)
        .map((c) => ({
          entityType: 'CLIENT' as const,
          id: c.id,
          code: c.gstin || 'PARTNER',
          firmName: c.firmName,
          contactPerson: c.personName || c.firmName,
          phone: normalizeIndianPhone(c.contact || '') || c.contact || '',
          district: c.district,
          state: c.state,
          stageOrStatus: c.monopolyStatus || 'Partner',
        }));

      return [...leadMatches, ...clientMatches].slice(0, 15);
    },
    [isDemoMode, leads, customers],
  );

  const toggleProformaCartSku = useCallback((leadId: string, product: PitchCatalogProduct) => {
    setProformaCartByLead((prev) => {
      const current = prev[leadId] || [];
      const exists = current.some((p) => p.id === product.id || p.brandName === product.brandName);
      const next = exists
        ? current.filter((p) => p.id !== product.id && p.brandName !== product.brandName)
        : [...current, product];
      return { ...prev, [leadId]: next };
    });
  }, []);

  const clearProformaCart = useCallback((leadId: string) => {
    setProformaCartByLead((prev) => {
      if (!prev[leadId]) return prev;
      const copy = { ...prev };
      delete copy[leadId];
      return copy;
    });
  }, []);

  const createYearlySlab = useCallback(
    async (input: {
      financialYear: string;
      slabName: string;
      minAnnualTurnover: number;
      maxAnnualTurnover?: number | null;
      incentivePercent: number;
      bonusReward: string;
      description: string;
      isActive?: boolean;
    }): Promise<YearlyIncentiveSlab> => {
      const maxOrder = yearlyIncentiveSlabs.reduce((m, s) => Math.max(m, s.sortOrder), 0);
      if (isDemoMode) {
        const nowIso = new Date().toISOString();
        const created: YearlyIncentiveSlab = {
          id: `demo-slab-${Date.now()}`,
          financialYear: input.financialYear || 'FY 2026-27',
          slabName: input.slabName.trim(),
          minAnnualTurnover: Number(input.minAnnualTurnover) || 0,
          maxAnnualTurnover: input.maxAnnualTurnover ?? null,
          incentivePercent: Number(input.incentivePercent) || 0,
          bonusReward: input.bonusReward.trim(),
          description: input.description.trim(),
          sortOrder: maxOrder + 1,
          isActive: input.isActive ?? true,
          isDemo: true,
          updatedBy: actorName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setYearlyIncentiveSlabs((prev) => [...prev, created]);
        return created;
      }
      const created = await leadsApi.createYearlyIncentiveSlabInDb({
        ...input,
        sortOrder: maxOrder + 1,
        isDemo: false,
        updatedBy: actorName,
      });
      setYearlyIncentiveSlabs((prev) => [...prev, created]);
      return created;
    },
    [yearlyIncentiveSlabs, isDemoMode, actorName],
  );

  const updateYearlySlab = useCallback(
    async (
      id: string,
      patch: Partial<{
        financialYear: string;
        slabName: string;
        minAnnualTurnover: number;
        maxAnnualTurnover: number | null;
        incentivePercent: number;
        bonusReward: string;
        giftArticleName: string | null;
        giftCategory: string | null;
        giftImageUrl: string | null;
        appliesTo: 'BOTH' | 'LEAD' | 'CLIENT';
        description: string;
        sortOrder: number;
        isActive: boolean;
      }>,
    ) => {
      if (isDemoMode) {
        setYearlyIncentiveSlabs((prev) =>
          prev.map((s) =>
            s.id === id ? { ...s, ...patch, updatedBy: actorName, updatedAt: new Date().toISOString() } : s,
          ),
        );
        return;
      }
      const updated = await leadsApi.updateYearlyIncentiveSlabInDb(id, { ...patch, updatedBy: actorName });
      setYearlyIncentiveSlabs((prev) => prev.map((s) => (s.id === id ? updated : s)));
    },
    [isDemoMode, actorName],
  );

  const reorderYearlySlab = useCallback(
    async (id: string, direction: 'up' | 'down') => {
      const sorted = [...yearlyIncentiveSlabs].sort((a, b) => a.sortOrder - b.sortOrder);
      const idx = sorted.findIndex((s) => s.id === id);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return;
      const cur = sorted[idx];
      const target = sorted[swapIdx];
      await Promise.all([
        updateYearlySlab(cur.id, { sortOrder: target.sortOrder }),
        updateYearlySlab(target.id, { sortOrder: cur.sortOrder }),
      ]);
    },
    [yearlyIncentiveSlabs, updateYearlySlab],
  );

  const deleteYearlySlab = useCallback(
    async (id: string) => {
      if (isDemoMode) {
        setYearlyIncentiveSlabs((prev) => prev.filter((s) => s.id !== id));
        return;
      }
      await leadsApi.deleteYearlyIncentiveSlabInDb(id);
      setYearlyIncentiveSlabs((prev) => prev.filter((s) => s.id !== id));
    },
    [isDemoMode],
  );

  const recordAcquisitionProformaActivity = useCallback(
    async (params: {
      leadId: string;
      proformaNumber: string;
      status: ProformaStatus;
      grandTotal: number;
      actionLabel: 'proforma_created' | 'quote_sent';
      notes?: string;
    }): Promise<void> => {
      if (!params.leadId) return;
      const nowIso = new Date().toISOString();
      const outcome = `${params.proformaNumber} · ${params.status}`;
      const defaultNotes =
        params.actionLabel === 'quote_sent'
          ? `Shared Lead Proforma ${params.proformaNumber} totalling ₹${Math.round(params.grandTotal).toLocaleString('en-IN')}.`
          : `Saved Lead Proforma ${params.proformaNumber} totalling ₹${Math.round(params.grandTotal).toLocaleString('en-IN')}.`;
      const activityType =
        params.actionLabel === 'quote_sent' ? 'Price List Shared' : 'Proforma Generated';

      if (isDemoMode) {
        const act: LeadActivity = {
          id: `demo-la-pi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          leadId: params.leadId,
          activityType,
          outcome,
          notes: params.notes || defaultNotes,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeadActivities((prev) => [act, ...prev]);
        return;
      }

      const act = await leadsApi
        .logLeadActivityInDb({
          leadId: params.leadId,
          activityType,
          outcome,
          notes: params.notes || defaultNotes,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      if (act) setLeadActivities((prev) => [act, ...prev]);
    },
    [isDemoMode, actorName],
  );

  const saveLeadProforma = useCallback(
    async (
      proforma: Omit<LeadProforma, 'id' | 'createdAt' | 'updatedAt' | 'isDemo'> & { id?: string },
    ): Promise<LeadProforma> => {
      const nowIso = new Date().toISOString();
      const isNew = !proforma.id || !leadProformas.some((p) => p.id === proforma.id);
      const resolvedWorkspace = resolveProformaWorkspace(proforma);
      const normalizedPayload = {
        ...proforma,
        workspace: resolvedWorkspace,
        leadId: resolvedWorkspace === 'acquisition' ? proforma.leadId || null : null,
        customerId: resolvedWorkspace === 'partner_crm' ? proforma.customerId || null : null,
        entityContext: (resolvedWorkspace === 'acquisition' ? 'LEAD' : 'CLIENT') as 'LEAD' | 'CLIENT',
      };

      if (isDemoMode) {
        const saved: LeadProforma = {
          ...normalizedPayload,
          id: normalizedPayload.id || `demo-pi-${Date.now()}`,
          isDemo: true,
          createdAt:
            leadProformas.find((p) => p.id === normalizedPayload.id)?.createdAt || nowIso,
          updatedAt: nowIso,
        };
        setLeadProformas((prev) => {
          const exists = prev.some((p) => p.id === saved.id);
          return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
        });
        if (resolvedWorkspace === 'acquisition' && saved.leadId && (isNew || saved.status === 'Sent' || saved.status === 'Accepted')) {
          const act: LeadActivity = {
            id: `demo-la-pi-${Date.now()}`,
            leadId: saved.leadId,
            activityType: 'Proforma Generated',
            outcome: `${saved.proformaNumber} · ${saved.status}`,
            notes: `Generated ${saved.items.length}-SKU Proforma Invoice totalling ₹${Math.round(saved.grandTotal).toLocaleString('en-IN')}.`,
            performedBy: actorName,
            isDemo: true,
            createdAt: nowIso,
          };
          setLeadActivities((prev) => [act, ...prev]);
        }
        return saved;
      }

      const saved = await leadsApi.upsertLeadProformaInDb({ ...normalizedPayload, isDemo: false });
      setLeadProformas((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
      });
      if (resolvedWorkspace === 'acquisition' && saved.leadId && (isNew || saved.status === 'Sent' || saved.status === 'Accepted')) {
        const act = await leadsApi
          .logLeadActivityInDb({
            leadId: saved.leadId,
            activityType: 'Proforma Generated',
            outcome: `${saved.proformaNumber} · ${saved.status}`,
            notes: `Generated ${saved.items.length}-SKU Proforma Invoice totalling ₹${Math.round(saved.grandTotal).toLocaleString('en-IN')}.`,
            performedBy: actorName,
            isDemo: false,
          })
          .catch(() => null);
        if (act) setLeadActivities((prev) => [act, ...prev]);
      }
      return saved;
    },
    [isDemoMode, leadProformas, actorName],
  );

  const cancelLeadProforma = useCallback(
    async (proformaId: string, reason: string): Promise<LeadProforma> => {
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        let updated: LeadProforma | null = null;
        setLeadProformas((prev) =>
          prev.map((p) => {
            if (p.id !== proformaId) return p;
            updated = {
              ...p,
              status: 'Cancelled',
              cancelReason: reason.trim(),
              cancelledAt: nowIso,
              cancelledBy: user?.id || null,
              updatedAt: nowIso,
            };
            return updated;
          }),
        );
        if (!updated) throw new Error('Proforma not found.');
        return updated;
      }
      const saved = await leadsApi.cancelProformaInDb(proformaId, reason);
      setLeadProformas((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      return saved;
    },
    [isDemoMode, user?.id],
  );

  const markLeadProformaConverted = useCallback(
    async (proformaId: string, margBillNo: string): Promise<LeadProforma> => {
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        let updated: LeadProforma | null = null;
        setLeadProformas((prev) =>
          prev.map((p) => {
            if (p.id !== proformaId) return p;
            updated = {
              ...p,
              status: 'Converted',
              margBillNo: margBillNo.trim(),
              convertedAt: nowIso,
              updatedAt: nowIso,
            };
            return updated;
          }),
        );
        if (!updated) throw new Error('Proforma not found.');
        return updated;
      }
      const saved = await leadsApi.markProformaConvertedInDb(proformaId, margBillNo);
      setLeadProformas((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      return saved;
    },
    [isDemoMode],
  );

  const convertPartnerProformaToSale = useCallback(
    async (params: {
      proformaId: string;
      saleDate: string;
      margBillNo?: string | null;
      notes?: string | null;
    }): Promise<ConvertPartnerPiResult> => {
      const target = leadProformas.find((p) => p.id === params.proformaId);
      const saleDate = (params.saleDate || '').slice(0, 10) || getIstTodayYmd();
      const cleanBillNo = params.margBillNo?.trim() || null;

      if (target && resolveProformaWorkspace(target) !== 'partner_crm') {
        throw new Error('Only Partner CRM (PI) proformas can be converted via Convert PI to Sale.');
      }
      if (target && !canConvertProformaRecord(target)) {
        throw new Error('This Proforma is already converted, cancelled, deleted, or empty.');
      }

      if (isDemoMode) {
        if (!target || !target.customerId) {
          throw new Error('Partner customer reference missing on Proforma.');
        }
        const newInv = buildConvertedInvoiceFromProforma({
          proforma: target,
          customerId: target.customerId,
          invoiceId: `demo-inv-pi-${Date.now()}`,
          saleDateIso: saleDate,
          margBillNo: cleanBillNo,
          isDemo: true,
        });
        await addInvoice(newInv);

        const nowIso = new Date().toISOString();
        setLeadProformas((prev) =>
          prev.map((p) =>
            p.id === target.id
              ? {
                  ...p,
                  status: 'Converted',
                  margBillNo: cleanBillNo || p.margBillNo || null,
                  convertedSaleId: newInv.id,
                  convertedInvoiceId: newInv.id,
                  convertedCustomerId: target.customerId,
                  conversionMode: 'partner_sale',
                  convertedAt: nowIso,
                  updatedAt: nowIso,
                }
              : p,
          ),
        );

        return {
          success: true,
          saleId: newInv.id,
          invoiceId: newInv.id,
          customerId: target.customerId,
          proformaNo: target.proformaNumber,
          invoiceNo: newInv.invoiceNo,
          isProvisional: !cleanBillNo,
          grandTotal: target.grandTotal,
          skuCount: newInv.items?.length || 0,
        };
      }

      const res = await leadsApi.convertPartnerProformaToSaleInDb({
        proformaId: params.proformaId,
        saleDate,
        margBillNo: cleanBillNo,
        notes: params.notes,
      });

      const nowIso = new Date().toISOString();
      setLeadProformas((prev) =>
        prev.map((p) =>
          p.id === params.proformaId
            ? {
                ...p,
                status: 'Converted',
                margBillNo: cleanBillNo || p.margBillNo || null,
                convertedSaleId: res.saleId || null,
                convertedInvoiceId: res.invoiceId || null,
                convertedCustomerId: res.customerId || null,
                conversionMode: 'partner_sale',
                convertedAt: nowIso,
                updatedAt: nowIso,
              }
            : p,
        ),
      );

      if (target) {
        void logCrmActivity({
          workspace: 'partner_crm',
          actionType: 'order_booked',
          entityType: 'proforma',
          entityId: target.id,
          entityName: target.billToFirm,
          districtState: [target.billToDistrict, target.billToState].filter(Boolean).join(', ') || null,
          outcome: res.isProvisional ? `Provisional CRM Sale (${res.invoiceNo})` : `Marg Bill #${res.invoiceNo}`,
          summaryText: `Converted ${res.proformaNo} to Sale (${res.skuCount} SKUs · ₹${Math.round(res.grandTotal).toLocaleString('en-IN')})`,
          metadata: {
            amount_inr: res.grandTotal,
            proforma_number: res.proformaNo,
            invoice_no: res.invoiceNo,
            is_provisional: res.isProvisional,
            customer_id: res.customerId,
          },
        }).catch(() => {});
      }

      await retryLoadData();
      return res;
    },
    [leadProformas, isDemoMode, addInvoice, retryLoadData],
  );

  const onboardLeadAndConvertProforma = useCallback(
    async (payload: OnboardLeadAndConvertPayload): Promise<OnboardLeadAndConvertResult> => {
      const targetLead = leads.find((l) => l.id === payload.leadId);
      if (!targetLead) throw new Error('Lead record not found.');
      if (targetLead.stage === 'Converted' || targetLead.convertedCustomerId || targetLead.convertedClientId) {
        throw new Error('Lead has already been converted to a Franchise Partner.');
      }

      const linkedProforma = payload.proformaId
        ? leadProformas.find((p) => p.id === payload.proformaId) || null
        : null;
      if (payload.proformaId && linkedProforma) {
        if (resolveProformaWorkspace(linkedProforma) !== 'acquisition') {
          throw new Error('Cross-workspace error: Only Acquisition (LPI) proformas can convert with Lead Onboarding.');
        }
        if (!canConvertProformaRecord(linkedProforma)) {
          throw new Error('This Lead Proforma is already converted, cancelled, deleted, or empty.');
        }
      }

      const saleDate = (payload.saleDate || '').slice(0, 10) || getIstTodayYmd();
      const cleanBillNo = payload.margBillNo?.trim() || null;

      if (isDemoMode) {
        const districtsToCheck =
          payload.monopolyDistricts.length > 0
            ? payload.monopolyDistricts
            : [{ state: payload.state, district: payload.city || targetLead.district || '' }];

        if (payload.isMonopoly && !payload.overrideConflict) {
          const check = checkDistrictMonopolyConflicts({
            selectedDistricts: districtsToCheck,
            isMonopoly: true,
            customers,
            leads,
            excludeLeadId: targetLead.id,
          });
          if (check.hasConflict) {
            const first = check.conflicts[0];
            throw new Error(
              `Monopoly conflict: ${first.district}, ${first.state} is already assigned to ${first.holderName}.`,
            );
          }
        }

        const primaryDistrict =
          districtsToCheck[0]?.district || payload.city || targetLead.district || payload.state;
        const cleanGstin = payload.gstin ? normalizeGstinCode(payload.gstin) : '';
        let tags = upsertStructuredTag([], 'Owner:', payload.assignedExecutiveName);
        tags = upsertStructuredTag(tags, 'Source:', targetLead.source);
        tags = upsertStructuredTag(tags, 'LeadCode:', targetLead.leadCode);
        tags = upsertStructuredTag(tags, 'NewPartnerHandover:', saleDate);
        if (cleanGstin) tags = upsertStructuredTag(tags, 'GSTIN:', cleanGstin);
        if (payload.dl20bNumber) tags = upsertStructuredTag(tags, 'DL20BNo:', payload.dl20bNumber.trim());
        if (payload.dl21bNumber) tags = upsertStructuredTag(tags, 'DL21BNo:', payload.dl21bNumber.trim());

        const newCustomer = await addCustomer({
          firmName: payload.firmName.trim(),
          personName: payload.contactName.trim(),
          email: payload.email?.trim() || undefined,
          contact: normalizeIndianPhone(payload.phone) || payload.phone.trim(),
          state: payload.state.trim(),
          district: primaryDistrict.trim(),
          city: (payload.city || primaryDistrict).trim(),
          address: payload.address?.trim() || undefined,
          gstin: cleanGstin || undefined,
          dl20bNumber: payload.dl20bNumber?.trim() || undefined,
          dl21bNumber: payload.dl21bNumber?.trim() || undefined,
          agreementSigned: true,
          agreementStatus: 'Signed',
          coveredDivisions: targetLead.interestedSegments,
          monthlyPotential: linkedProforma ? linkedProforma.grandTotal : targetLead.expectedFirstOrderValue,
          preferredPaymentMode: 'NEFT',
          tier: 'Bronze',
          monopolyStatus: payload.isMonopoly ? 'Monopoly' : 'Open',
          tags,
        });

        let createdInvId: string | null = null;
        let createdInvNo: string | null = null;
        let skuCount = 0;

        if (linkedProforma) {
          const demoInv = buildConvertedInvoiceFromProforma({
            proforma: linkedProforma,
            customerId: newCustomer.id,
            invoiceId: `demo-inv-onb-${Date.now()}`,
            saleDateIso: saleDate,
            margBillNo: cleanBillNo,
            isDemo: true,
          });
          await addInvoice(demoInv);
          createdInvId = demoInv.id;
          createdInvNo = demoInv.invoiceNo;
          skuCount = demoInv.items?.length || 0;
        }

        await addTask({
          customerId: newCustomer.id,
          customerName: newCustomer.firmName,
          task: `[TaskType:General Follow-Up | Priority:High | Exec:${payload.assignedExecutiveName}] New Partner Onboarded${linkedProforma ? ` (${linkedProforma.proformaNumber})` : ''} — Welcome Call (${primaryDistrict}, ${payload.state})`,
          dueDate: new Date(Date.now() + 4 * 3_600_000).toISOString(),
          taskType: 'General Follow-Up',
          priority: 'High',
          assignedExecutive: payload.assignedExecutiveName,
        });

        const nowIso = new Date().toISOString();
        setLeads((prev) =>
          prev.map((l) =>
            l.id === targetLead.id
              ? {
                  ...l,
                  stage: 'Converted',
                  firmName: payload.firmName.trim(),
                  contactPerson: payload.contactName.trim(),
                  state: payload.state.trim(),
                  district: primaryDistrict.trim(),
                  cityTown: payload.city?.trim() || primaryDistrict.trim(),
                  territoryLockType: payload.isMonopoly ? 'Monopoly' : 'Open',
                  monopolyReservedUntil: null,
                  gstin: cleanGstin || l.gstin,
                  dl20bNumber: payload.dl20bNumber?.trim() || l.dl20bNumber,
                  dl21bNumber: payload.dl21bNumber?.trim() || l.dl21bNumber,
                  convertedClientId: newCustomer.id,
                  convertedCustomerId: newCustomer.id,
                  convertedAt: nowIso,
                  convertedBy: actorName,
                  allocatedCrmExecutive: payload.assignedExecutiveName,
                  updatedAt: nowIso,
                }
              : l,
          ),
        );

        if (linkedProforma) {
          setLeadProformas((prev) =>
            prev.map((p) =>
              p.id === linkedProforma.id
                ? {
                    ...p,
                    status: 'Converted',
                    margBillNo: cleanBillNo || p.margBillNo || null,
                    convertedSaleId: createdInvId,
                    convertedInvoiceId: createdInvId,
                    convertedCustomerId: newCustomer.id,
                    conversionMode: 'lead_onboarding',
                    convertedAt: nowIso,
                    updatedAt: nowIso,
                  }
                : p,
            ),
          );
        }

        const act: LeadActivity = {
          id: `demo-la-onb-${Date.now()}`,
          leadId: targetLead.id,
          activityType: 'Stage Change',
          outcome: 'Converted',
          notes: `Onboarded ${payload.firmName.trim()} to Partner CRM (${payload.assignedExecutiveName})${linkedProforma ? ` & booked ${linkedProforma.proformaNumber} (${skuCount} SKUs · ₹${Math.round(linkedProforma.grandTotal).toLocaleString('en-IN')})` : ''}.`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeadActivities((prev) => [act, ...prev]);

        return {
          success: true,
          customerId: newCustomer.id,
          saleId: createdInvId,
          invoiceId: createdInvId,
          leadId: targetLead.id,
          proformaNo: linkedProforma?.proformaNumber || null,
          invoiceNo: createdInvNo,
          isProvisional: Boolean(linkedProforma && !cleanBillNo),
          grandTotal: linkedProforma ? linkedProforma.grandTotal : 0,
          skuCount,
        };
      }

      const res = await leadsApi.onboardLeadAndConvertProformaInDb({
        leadId: payload.leadId,
        proformaId: payload.proformaId || null,
        firmName: payload.firmName,
        contactName: payload.contactName,
        phone: payload.phone,
        email: payload.email,
        address: payload.address,
        city: payload.city,
        state: payload.state,
        dl20bNumber: payload.dl20bNumber,
        dl21bNumber: payload.dl21bNumber,
        gstin: payload.gstin,
        isMonopoly: payload.isMonopoly,
        monopolyDistricts: payload.monopolyDistricts,
        assignedExecutiveId: payload.assignedExecutiveId,
        assignedExecutiveName: payload.assignedExecutiveName,
        saleDate,
        margBillNo: cleanBillNo,
        overrideConflict: payload.overrideConflict,
      });

      const nowIso = new Date().toISOString();
      setLeads((prev) =>
        prev.map((l) =>
          l.id === payload.leadId
            ? {
                ...l,
                stage: 'Converted',
                convertedClientId: res.customerId,
                convertedCustomerId: res.customerId,
                convertedAt: nowIso,
                allocatedCrmExecutive: payload.assignedExecutiveName,
                updatedAt: nowIso,
              }
            : l,
        ),
      );
      if (payload.proformaId) {
        setLeadProformas((prev) =>
          prev.map((p) =>
            p.id === payload.proformaId
              ? {
                  ...p,
                  status: 'Converted',
                  margBillNo: cleanBillNo || p.margBillNo || null,
                  convertedSaleId: res.saleId,
                  convertedInvoiceId: res.invoiceId,
                  convertedCustomerId: res.customerId,
                  conversionMode: 'lead_onboarding',
                  convertedAt: nowIso,
                  updatedAt: nowIso,
                }
              : p,
          ),
        );
      }

      void logCrmActivity({
        workspace: 'leads_acquisition',
        actionType: res.proformaNo ? 'order_booked' : 'lead_stage_changed',
        entityType: 'lead',
        entityId: targetLead.id,
        entityName: payload.firmName.trim(),
        districtState: [payload.city || targetLead.district, payload.state].filter(Boolean).join(', ') || null,
        outcome: res.proformaNo
          ? `Converted & Booked ${res.proformaNo}`
          : 'Converted to Franchise Partner',
        summaryText: res.proformaNo
          ? `Onboarded ${payload.firmName.trim()} to Partner CRM + booked ${res.proformaNo} (₹${Math.round(res.grandTotal).toLocaleString('en-IN')})`
          : `Onboarded ${payload.firmName.trim()} to Partner CRM (${payload.assignedExecutiveName})`,
        metadata: {
          lead_id: targetLead.id,
          customer_id: res.customerId,
          proforma_number: res.proformaNo,
          amount_inr: res.grandTotal,
          is_monopoly: payload.isMonopoly,
        },
      }).catch(() => {});

      await Promise.all([refreshLeads(), retryLoadData()]);
      return res;
    },
    [leads, leadProformas, isDemoMode, customers, addCustomer, addInvoice, addTask, actorName, refreshLeads, retryLoadData],
  );

  const updateLeadProformaStatus = useCallback(
    async (proformaId: string, nextStatus: ProformaStatus): Promise<LeadProforma> => {
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        let updated: LeadProforma | null = null;
        setLeadProformas((prev) =>
          prev.map((p) => {
            if (p.id !== proformaId) return p;
            updated = { ...p, status: nextStatus, updatedAt: nowIso };
            return updated;
          }),
        );
        if (!updated) throw new Error('Proforma not found.');
        return updated;
      }
      const saved = await leadsApi.updateProformaStatusInDb(proformaId, nextStatus);
      setLeadProformas((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      return saved;
    },
    [isDemoMode],
  );

  const purgeLeadProforma = useCallback(
    async (proformaId: string): Promise<void> => {
      if (!isDemoMode) {
        await leadsApi.purgeLeadProformaForeverInDb(proformaId);
      }
      setLeadProformas((prev) => prev.filter((p) => p.id !== proformaId));
    },
    [isDemoMode],
  );

  const submitRateApproval = useCallback(
    async (input: {
      leadId: string;
      proformaId?: string | null;
      requestType: RateApprovalRequestType;
      productSummary: string;
      standardOffer: string;
      requestedOffer: string;
      expectedOrderValue: number;
      justification: string;
      routedTo: 'Team Lead' | 'Management';
    }): Promise<AcquisitionRateApproval> => {
      const nowIso = new Date().toISOString();
      const requestCode = `REQ-2026-${String(rateApprovals.length + 1).padStart(4, '0')}`;
      if (isDemoMode) {
        const created: AcquisitionRateApproval = {
          id: `demo-apr-${Date.now()}`,
          requestCode,
          leadId: input.leadId,
          proformaId: input.proformaId ?? null,
          requestType: input.requestType,
          productSummary: input.productSummary.trim(),
          standardOffer: input.standardOffer.trim(),
          requestedOffer: input.requestedOffer.trim(),
          expectedOrderValue: Number(input.expectedOrderValue) || 0,
          justification: input.justification.trim(),
          requestedBy: actorName,
          routedTo: input.routedTo,
          status: 'Pending',
          decisionNote: null,
          decidedBy: null,
          decidedAt: null,
          validUntil: null,
          isDemo: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setRateApprovals((prev) => [created, ...prev]);
        if (input.proformaId) {
          setLeadProformas((prev) =>
            prev.map((p) =>
              p.id === input.proformaId
                ? { ...p, status: 'Pending Approval', approvalId: created.id, updatedAt: nowIso }
                : p,
            ),
          );
        }
        const act: LeadActivity = {
          id: `demo-la-apr-${Date.now()}`,
          leadId: input.leadId,
          activityType: 'Rate Approval',
          outcome: `${requestCode} · Pending (${input.routedTo})`,
          notes: `${input.requestType}: ${input.requestedOffer} (Std: ${input.standardOffer})`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeadActivities((prev) => [act, ...prev]);
        return created;
      }

      const created = await leadsApi.createRateApprovalInDb({
        requestCode,
        leadId: input.leadId,
        proformaId: input.proformaId,
        requestType: input.requestType,
        productSummary: input.productSummary,
        standardOffer: input.standardOffer,
        requestedOffer: input.requestedOffer,
        expectedOrderValue: input.expectedOrderValue,
        justification: input.justification,
        requestedBy: actorName,
        routedTo: input.routedTo,
        isDemo: false,
      });
      setRateApprovals((prev) => [created, ...prev]);
      if (input.proformaId) {
        const targetPi = leadProformas.find((p) => p.id === input.proformaId);
        if (targetPi) {
          await saveLeadProforma({ ...targetPi, status: 'Pending Approval', approvalId: created.id }).catch(
            () => {},
          );
        }
      }
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId: input.leadId,
          activityType: 'Rate Approval',
          outcome: `${requestCode} · Pending (${input.routedTo})`,
          notes: `${input.requestType}: ${input.requestedOffer}`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return created;
    },
    [isDemoMode, rateApprovals.length, actorName, leadProformas, saveLeadProforma],
  );

  const decideRateApproval = useCallback(
    async (params: {
      id: string;
      status: RateApprovalStatus;
      decisionNote: string;
      validUntil?: string | null;
    }): Promise<AcquisitionRateApproval> => {
      const target = rateApprovals.find((a) => a.id === params.id);
      if (!target) throw new Error('Approval request not found');
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        const updated: AcquisitionRateApproval = {
          ...target,
          status: params.status,
          decisionNote: params.decisionNote.trim(),
          decidedBy: actorName,
          decidedAt: nowIso,
          validUntil: params.validUntil ?? target.validUntil ?? null,
          updatedAt: nowIso,
        };
        setRateApprovals((prev) => prev.map((a) => (a.id === params.id ? updated : a)));
        if (updated.proformaId) {
          setLeadProformas((prev) =>
            prev.map((p) =>
              p.id === updated.proformaId
                ? {
                    ...p,
                    status: params.status === 'Approved' ? 'Approved' : 'Draft',
                    approvalId: updated.id,
                    updatedAt: nowIso,
                  }
                : p,
            ),
          );
        }
        const act: LeadActivity = {
          id: `demo-la-dec-${Date.now()}`,
          leadId: updated.leadId,
          activityType: 'Rate Approval',
          outcome: `${updated.requestCode} · ${params.status}`,
          notes: params.decisionNote || `Decision by ${actorName}`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeadActivities((prev) => [act, ...prev]);
        return updated;
      }

      const updated = await leadsApi.decideRateApprovalInDb({
        id: params.id,
        status: params.status,
        decisionNote: params.decisionNote,
        decidedBy: actorName,
        validUntil: params.validUntil,
      });
      setRateApprovals((prev) => prev.map((a) => (a.id === params.id ? updated : a)));
      if (updated.proformaId) {
        setLeadProformas((prev) =>
          prev.map((p) =>
            p.id === updated.proformaId
              ? {
                  ...p,
                  status: params.status === 'Approved' ? 'Approved' : 'Draft',
                  approvalId: updated.id,
                  updatedAt: nowIso,
                }
              : p,
          ),
        );
      }
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId: updated.leadId,
          activityType: 'Rate Approval',
          outcome: `${updated.requestCode} · ${params.status}`,
          notes: params.decisionNote || `Decision by ${actorName}`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return updated;
    },
    [rateApprovals, isDemoMode, actorName],
  );

  const value = useMemo<LeadsContextType>(
    () => ({
      leads,
      leadActivities,
      sampleDispatches,
      districtAvailabilityMap,
      territoryWhitespaceList,
      pitchCatalogProducts,
      topDemandingProducts,
      companyPitchAssets,
      yearlyIncentiveSlabs,
      leadProformas,
      rateApprovals,
      proformaCartByLead,
      battlecards,
      collaterals,
      collateralShareEvents,
      sequences,
      channelSpend,
      acquisitionTargets,
      acquisitionTasks,
      leadsLoading,
      availableSources,
      addCustomLeadSource,
      refreshLeads,
      getDistrictAvailability,
      checkDuplicate,
      addLead,
      bulkImportLeads,
      mergeDuplicateLead,
      toggleLeadDndOptOut,
      updateLeadStage,
      markLeadInvalidNumberDead,
      reassignLeads,
      reactivateDeadLead,
      transferLeadsBetweenExecutives,
      addDemandedMolecule,
      removeDemandedMolecule,
      updateLeadDemandNotes,
      updateLeadDetails,
      createPitchAsset,
      updatePitchAsset,
      reorderPitchAsset,
      deletePitchAsset,
      createBattlecard,
      updateBattlecard,
      reorderBattlecard,
      deleteBattlecard,
      createCollateral,
      updateCollateral,
      deleteCollateral,
      shareCollateralWithLead,
      recordDemoCollateralView,
      enrollLeadsInSequence,
      advanceLeadSequenceStep,
      unenrollLeadFromSequence,
      createSequence,
      upsertChannelSpend,
      logLeadCall,
      rescheduleLeadFollowup,
      upsertExecutiveTarget,
      createAcquisitionTask,
      replyOrUpdateAcquisitionTask,
      sendTaskReminder,
      searchLeadsAndClients,
      toggleProformaCartSku,
      clearProformaCart,
      createYearlySlab,
      updateYearlySlab,
      reorderYearlySlab,
      deleteYearlySlab,
      saveLeadProforma,
      recordAcquisitionProformaActivity,
      cancelLeadProforma,
      markLeadProformaConverted,
      convertPartnerProformaToSale,
      onboardLeadAndConvertProforma,
      updateLeadProformaStatus,
      purgeLeadProforma,
      submitRateApproval,
      decideRateApproval,
      logLeadWhatsApp,
      reserveLeadMonopoly,
      releaseLeadMonopoly,
      dispatchSampleKit,
      updateSampleDispatchStatus,
      convertLeadToClient,
      resetDemoLeads,
    }),
    [
      leads,
      leadActivities,
      sampleDispatches,
      districtAvailabilityMap,
      territoryWhitespaceList,
      pitchCatalogProducts,
      topDemandingProducts,
      companyPitchAssets,
      yearlyIncentiveSlabs,
      leadProformas,
      rateApprovals,
      proformaCartByLead,
      battlecards,
      collaterals,
      collateralShareEvents,
      sequences,
      channelSpend,
      acquisitionTargets,
      acquisitionTasks,
      leadsLoading,
      availableSources,
      addCustomLeadSource,
      refreshLeads,
      getDistrictAvailability,
      checkDuplicate,
      addLead,
      bulkImportLeads,
      mergeDuplicateLead,
      toggleLeadDndOptOut,
      updateLeadStage,
      markLeadInvalidNumberDead,
      reassignLeads,
      reactivateDeadLead,
      transferLeadsBetweenExecutives,
      addDemandedMolecule,
      removeDemandedMolecule,
      updateLeadDemandNotes,
      updateLeadDetails,
      createPitchAsset,
      updatePitchAsset,
      reorderPitchAsset,
      deletePitchAsset,
      createBattlecard,
      updateBattlecard,
      reorderBattlecard,
      deleteBattlecard,
      createCollateral,
      updateCollateral,
      deleteCollateral,
      shareCollateralWithLead,
      recordDemoCollateralView,
      enrollLeadsInSequence,
      advanceLeadSequenceStep,
      unenrollLeadFromSequence,
      createSequence,
      upsertChannelSpend,
      logLeadCall,
      rescheduleLeadFollowup,
      upsertExecutiveTarget,
      createAcquisitionTask,
      replyOrUpdateAcquisitionTask,
      sendTaskReminder,
      searchLeadsAndClients,
      toggleProformaCartSku,
      clearProformaCart,
      createYearlySlab,
      updateYearlySlab,
      reorderYearlySlab,
      deleteYearlySlab,
      saveLeadProforma,
      recordAcquisitionProformaActivity,
      cancelLeadProforma,
      markLeadProformaConverted,
      convertPartnerProformaToSale,
      onboardLeadAndConvertProforma,
      updateLeadProformaStatus,
      purgeLeadProforma,
      submitRateApproval,
      decideRateApproval,
      logLeadWhatsApp,
      reserveLeadMonopoly,
      releaseLeadMonopoly,
      dispatchSampleKit,
      updateSampleDispatchStatus,
      convertLeadToClient,
      resetDemoLeads,
    ],
  );

  return <LeadsContext.Provider value={value}>{children}</LeadsContext.Provider>;
};

export const useLeads = () => {
  const ctx = useContext(LeadsContext);
  if (!ctx) throw new Error('useLeads must be used within a LeadsProvider');
  return ctx;
};
