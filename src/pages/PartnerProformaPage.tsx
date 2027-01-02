import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileSpreadsheet,
  HelpCircle,
  History,
  Keyboard,
  MapPin,
  MessageCircle,
  Percent,
  PhoneCall,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  TrendingUp,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useLeads } from '../contexts/LeadsContext';
import { useToast } from '../contexts/ToastContext';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { useCanonicalProducts } from '../hooks/useCanonicalProducts';
import { useMargProformaKeyboard } from '../hooks/useMargProformaKeyboard';
import { formatINR } from '../lib/currencyFormat';
import {
  computeBillDiscountAmount,
  parseBillDiscountFromNotes,
  pushRemovedRowUndo,
  serializeBillDiscountIntoNotes,
  type BillDiscountSpec,
  type RemovedRowUndoEntry,
} from '../lib/margProformaEngine';
import { computeDefaultFreeQty, numberToIndianWords } from '../lib/leadsEngine';
import { formatPartnerDisplayName } from '../lib/partnerDisplay';
import {
  extractPartnerMeta,
  formatDispatchCopyText,
  getSanctionedCreditLimit,
  isValidGstin,
} from '../lib/partnerMetadata';
import { openProformaPrintWindow } from '../lib/proformaPrint';
import {
  DEFAULT_CREDIT_GOV_SETTINGS,
  evaluateProformaCreditTrafficLight,
  type CreditGovernanceSettings,
} from '../lib/workingCapitalEngine';
import {
  fetchCreditGovernanceSettings,
  recordLostOrderEvent,
  upsertCreditGovernanceSettings,
  type LostOrderEventInput,
} from '../services/workingCapitalApi';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { searchProductsSmart } from '../lib/smartProductSearch';
import { MargProductSelectModal } from '../components/leads/MargProductSelectModal';
import { RequestRateApprovalModal } from '../components/leads/RequestRateApprovalModal';
import { ProformaRegisterView } from '../components/proforma/ProformaRegisterView';
import { PartySelectGateModal } from '../components/proforma/PartySelectGateModal';
import { LeadSelectGateModal } from '../components/proforma/LeadSelectGateModal';
import {
  ProformaAlterationModal,
  type AcquisitionLeadAdvanceStage,
} from '../components/proforma/ProformaAlterationModal';
import { ConvertPiToSaleModal } from '../components/proforma/ConvertPiToSaleModal';
import { LeadToPartnerOnboardingModal } from '../components/proforma/LeadToPartnerOnboardingModal';
import { canConvertProformaRecord } from '../lib/proformaConversion';
import {
  LastDealHistoryPopover,
  UnsavedChangesDialog,
} from '../components/proforma/LastDealHistoryPopover';
import {
  BillDiscountModal,
  CopyPreviousProformaModal,
  GstSlabSummaryModal,
  KeyboardCheatSheetModal,
  PharmaSchemePickerModal,
  ReverseNetRateModal,
  ShareExportHubModal,
} from '../components/proforma/MargShortcutModals';
import { loadPcdProductOverrides } from '../lib/pcdUnitEconomics';
import { sanitizePharmaText } from '../lib/textSanitizer';
import { getEnterpriseSettings } from '../lib/workspace';
import { logCrmActivity } from '../services/activityLogger';
import {
  fetchNextAvailableProformaNumberFromDb,
  fetchProformaRegisterWindowFromDb,
  softDeleteLeadProformaInDb,
} from '../services/leadsApi';
import {
  evaluateProformaGuardrailsOnServer,
  fetchProformaCostSignals,
  type FetchCostSignalsResult,
} from '../services/proformaGuardrailApi';
import {
  buildClientRateMemoryMap,
  buildLeadRateMemoryMap,
  buildPartnerWhatsAppText,
  computePartnerProformaTotals,
  createPartnerRowFromProduct,
  detectTaxTypeForSupply,
  evaluateRowGuardrail,
  exportPartnerProformaXlsx,
  filterProformasByWorkspace,
  formatShortDateIN,
  lookupClientPreviousRate,
  nextWorkspaceProformaNumber,
  normProductKey,
  recalcPartnerRow,
  resolveProformaWorkspace,
  type PartnerProformaRow,
  type ProductCostSignal,
  type ProformaWorkspaceMode,
  type ServerGuardrailResult,
} from '../lib/partnerProforma';
import {
  formatProformaTerritory,
  getLeadTerritoryFromRecord,
  getProformaTerritoryFromRecord,
  getRegisterDateBounds,
  getSkuDealHistoryForClient,
  shouldShowMarginGuardrails,
  type ProformaDatePreset,
  type UnlistedProspectDraft,
} from '../lib/proformaCommandHub';
import type { Customer, Invoice, Lead, LeadProforma, PitchCatalogProduct, ProformaStatus } from '../types';

const STATUS_BADGE_MAP: Record<ProformaStatus, string> = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
  'Pending Approval': 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
  Sent: 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700',
  Accepted: 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
  Shared: 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700',
  Converted: 'bg-violet-50 text-violet-700 border-violet-300 dark:bg-violet-950/50 dark:text-violet-200 dark:border-violet-700',
  Expired: 'bg-orange-50 text-orange-800 border-orange-300 dark:bg-orange-950/50 dark:text-orange-200 dark:border-orange-700',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-700',
};

const DRAFT_STORAGE_PREFIX = 'madrosc_partner_pi_draft_v1';

interface SavedDraftPayload {
  savedAt: string;
  customerId?: string;
  leadId?: string;
  proformaNumber: string;
  status: ProformaStatus;
  taxType: 'CGST_SGST' | 'IGST';
  validityDays: number;
  paymentTerms: string;
  notes: string;
  freightAmount: number;
  freightGstPct: number;
  freightNote: string;
  billDiscount?: BillDiscountSpec;
  items: PartnerProformaRow[];
}

function makeRowId(): string {
  return `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function isDateExpired(dateStr?: string): boolean {
  if (!dateStr) return false;
  const ms = new Date(`${dateStr.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(ms)) return false;
  return ms < new Date().setHours(0, 0, 0, 0);
}

export interface PartnerProformaPageProps {
  workspaceMode?: ProformaWorkspaceMode;
}

const PartnerProformaPage: React.FC<PartnerProformaPageProps> = ({
  workspaceMode = 'partner_crm',
}) => {
  const isAcquisition = workspaceMode === 'acquisition';
  const isPartnerCrm = !isAcquisition;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { customers, invoices, products: appProducts, userSettings, paymentCommitments, isDemoMode } = useApp();
  const { user, userDisplayName, userRole, selectWorkspace } = useAuth();
  const { isSuperAdmin } = useUserPermissions();
  const { addToast } = useToast();
  const {
    leads,
    leadProformas,
    proformaCartByLead,
    clearProformaCart,
    updateLeadStage,
    recordAcquisitionProformaActivity,
    saveLeadProforma,
    cancelLeadProforma,
    markLeadProformaConverted,
    convertPartnerProformaToSale,
    onboardLeadAndConvertProforma,
    updateLeadProformaStatus,
    purgeLeadProforma,
  } = useLeads();
  const { products: canonicalProducts } = useCanonicalProducts();

  const company = useMemo(
    () => ({
      ...getEnterpriseSettings().company,
      ...(userSettings?.enterpriseSettings?.company || {}),
    }),
    [userSettings],
  );
  const actorName = userDisplayName || user?.email?.split('@')[0] || 'Executive';

  // Super Admin screen-share-safe toggle — STRICTLY hidden by default and NEVER active in acquisition
  const [showAdminCostCols, setShowAdminCostCols] = useState(false);
  const showMargins = isPartnerCrm && shouldShowMarginGuardrails(isSuperAdmin, showAdminCostCols);

  // Cost signals strictly from CRM Product Sheet (never fetched/evaluated in acquisition workspace)
  const [costSignals, setCostSignals] = useState<FetchCostSignalsResult>({
    signals: [],
    byProductId: new Map(),
    byBrandKey: new Map(),
    source: 'unavailable',
  });
  const [serverGuardrails, setServerGuardrails] = useState<Map<string, ServerGuardrailResult>>(new Map());

  // Live override tick (refreshes when user edits product rates/MRP/cost on /products)
  const [overrideTick, setOverrideTick] = useState(0);
  useEffect(() => {
    const onUpdate = () => setOverrideTick((t) => t + 1);
    window.addEventListener('pcd-product-overrides-updated', onUpdate);
    return () => window.removeEventListener('pcd-product-overrides-updated', onUpdate);
  }, []);

  // Load Product Sheet cost signals once / when Product Sheet changes (strictly partner_crm only)
  useEffect(() => {
    if (isAcquisition) {
      setCostSignals({
        signals: [],
        byProductId: new Map(),
        byBrandKey: new Map(),
        source: 'unavailable',
      });
      return;
    }
    let active = true;
    void fetchProformaCostSignals({
      isSuperAdmin,
      isDemoMode,
      products: appProducts,
    }).then((res) => {
      if (active) setCostSignals(res);
    });
    return () => {
      active = false;
    };
  }, [isAcquisition, isSuperAdmin, isDemoMode, appProducts, overrideTick]);

  // Catalog map (Rate List strictly from Product Sheet + /products overrides)
  const appProductRateMap = useMemo(() => {
    const m = new Map<string, number>();
    const overrides = loadPcdProductOverrides();
    for (const p of appProducts || []) {
      const ov = overrides[p.id] || {};
      const selling =
        Number(ov.netPcdRate) > 0
          ? Number(ov.netPcdRate)
          : Number(p.sellingRate) > 0
            ? Number(p.sellingRate)
            : Number(ov.pts) > 0
              ? Number(ov.pts)
              : Number(ov.ptr) > 0
                ? Number(ov.ptr)
                : Number(p.purchaseRate) || 0;
      if (selling > 0) {
        m.set(`id:${p.id}`, selling);
        const bk = normProductKey(p.brandName);
        if (bk) m.set(`name:${bk}`, selling);
      }
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appProducts, overrideTick]);

  const effectiveCatalog = useMemo<PitchCatalogProduct[]>(() => {
    const overrides = loadPcdProductOverrides();
    const appById = new Map<string, (typeof appProducts)[number]>();
    const appByName = new Map<string, (typeof appProducts)[number]>();
    for (const ap of appProducts || []) {
      if (!String(ap.brandName || '').trim() || ap.status === 'Inactive') continue;
      appById.set(ap.id, ap);
      const key = normProductKey(ap.brandName);
      if (key) appByName.set(key, ap);
    }

    const baseList: PitchCatalogProduct[] =
      canonicalProducts.length > 0
        ? canonicalProducts
        : (appProducts || [])
            .filter((p) => p.status !== 'Inactive' && String(p.brandName || '').trim().length > 0)
            .map((p) => ({
              id: p.id,
              brandName: p.brandName,
              composition: p.composition,
              segment: p.segment || 'General',
              packing: p.packing,
              hsnCode: p.hsnCode || '30049099',
              gstPercentage: Number(p.gstPercentage) || 5,
              mrp: Number(p.mrp) || 0,
              ptr: Number(p.sellingRate || p.purchaseRate) || 0,
              pts: Number(p.sellingRate || p.purchaseRate) || 0,
              schemeLabel: p.schemeText || 'Net',
              stockQty: p.stockQty ?? null,
              stockStatus: 'In Stock' as const,
              clinicalUses: p.clinicalUses || [],
              lifecycleTag: p.lifecycleTag || 'Standard',
              peakSeasonMonths: p.peakSeasonMonths || [],
              indicationSummary: p.indicationSummary,
              searchKeywords: p.searchKeywords || [],
              status: p.status,
            }));

    // Strictly source Rate & MRP from Product Sheet (public.products + /products overrides).
    // ZERO data pulled from Purchase Orders / Purchase section.
    return baseList
      .filter((p) => String(p.brandName || '').trim().length > 0 && p.status !== 'Inactive')
      .map((p) => {
        const cleanBrand = String(p.brandName || '').trim();
        const ap = appById.get(p.id) || appByName.get(normProductKey(cleanBrand));
        const ov = overrides[p.id] || (ap ? overrides[ap.id] : undefined) || {};

        const mrp =
          Number(ap?.mrp) > 0
            ? Number(ap!.mrp)
            : Number(p.mrp) > 0
              ? Number(p.mrp)
              : 0;

        const explicitSelling = Number(ap?.sellingRate) > 0 ? Number(ap!.sellingRate) : 0;
        const rawAppRate = Number(ap?.purchaseRate) || 0;
        const appRateIsSelling = rawAppRate > 0 && (mrp <= 0 || rawAppRate >= mrp * 0.35);

        const ovNetRate = Number(ov.netPcdRate) > 0 ? Number(ov.netPcdRate) : 0;
        const ovPts = Number(ov.pts) > 0 ? Number(ov.pts) : 0;
        const ovPtr = Number(ov.ptr) > 0 ? Number(ov.ptr) : 0;

        const pts =
          ovNetRate > 0
            ? ovNetRate
            : explicitSelling > 0
              ? explicitSelling
              : Number(p.pts) > 0
                ? Number(p.pts)
                : ovPts > 0
                  ? ovPts
                  : Number(p.ptr) > 0
                    ? Number(p.ptr)
                    : ovPtr > 0
                      ? ovPtr
                      : appRateIsSelling
                        ? rawAppRate
                        : 0;

        const ptr =
          Number(p.ptr) > 0
            ? Number(p.ptr)
            : ovPtr > 0
              ? ovPtr
              : pts;

        const schemeLabel =
          ov.schemeLabel
            ? String(ov.schemeLabel).trim()
            : ap?.schemeText?.trim()
              ? ap.schemeText.trim()
              : p.schemeLabel || 'Net';

        return {
          ...p,
          brandName: cleanBrand,
          composition: ap?.composition || p.composition || '',
          packing: ap?.packing || p.packing || '',
          hsnCode: ap?.hsnCode || p.hsnCode || '30049099',
          gstPercentage:
            Number(ov.gstPercentage) > 0
              ? Number(ov.gstPercentage)
              : Number(ap?.gstPercentage) > 0
                ? Number(ap!.gstPercentage)
                : Number(p.gstPercentage) || 5,
          mrp,
          pts,
          ptr,
          schemeLabel,
        };
      })
      .sort((a, b) => a.brandName.localeCompare(b.brandName, undefined, { sensitivity: 'base' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonicalProducts, appProducts, overrideTick]);

  // Active URL params & Stage 1-4 Hub state
  const paramCustomerId = isPartnerCrm ? searchParams.get('customerId') || '' : '';
  const paramLeadId = isAcquisition ? searchParams.get('leadId') || '' : '';
  const paramProformaId = searchParams.get('proformaId') || '';
  const paramClone = searchParams.get('clone') === '1';
  const hydratedParamProformaKeyRef = useRef<string>('');

  const [viewMode, setViewMode] = useState<'register' | 'sheet'>(() =>
    paramCustomerId || paramLeadId || paramProformaId ? 'sheet' : 'register',
  );
  const [datePreset, setDatePreset] = useState<ProformaDatePreset>('this_month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [registerServerRows, setRegisterServerRows] = useState<LeadProforma[] | null>(null);
  const [registerTotalServerCount, setRegisterTotalServerCount] = useState<number | undefined>(undefined);
  const [registerLoading, setRegisterLoading] = useState(false);

  const [partyGateOpen, setPartyGateOpen] = useState(false);
  const [leadGateOpen, setLeadGateOpen] = useState(false);
  const [rateApprovalModalOpen, setRateApprovalModalOpen] = useState(false);
  const [partyGateMode, setPartyGateMode] = useState<'new' | 'change_party' | 'clone_new_party'>('new');
  const [pendingCloneProforma, setPendingCloneProforma] = useState<LeadProforma | null>(null);
  const [alterationProforma, setAlterationProforma] = useState<LeadProforma | null>(null);

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(paramCustomerId);
  const [selectedLeadId, setSelectedLeadId] = useState<string>(paramLeadId);
  const [unlistedProspect, setUnlistedProspect] = useState<UnlistedProspectDraft | null>(null);
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);
  const [dealHistoryTargetRow, setDealHistoryTargetRow] = useState<PartnerProformaRow | null>(null);
  const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false);

  // Credit Traffic Light + Stockout / Lost Order modal state
  const [creditGovSettings, setCreditGovSettings] = useState<CreditGovernanceSettings>(
    DEFAULT_CREDIT_GOV_SETTINGS,
  );
  const [margSyncHoursAgo, setMargSyncHoursAgo] = useState<number | null>(null);
  const [verifiedPromiseDate, setVerifiedPromiseDate] = useState('');
  const [creditOverrideEnabled, setCreditOverrideEnabled] = useState(false);
  const [creditOverrideReason, setCreditOverrideReason] = useState('');
  const [togglingShadowMode, setTogglingShadowMode] = useState(false);
  const [lostOrderModalOpen, setLostOrderModalOpen] = useState(false);
  const [lostBrandName, setLostBrandName] = useState('');
  const [lostProductId, setLostProductId] = useState<string>('');
  const [lostReasonCode, setLostReasonCode] =
    useState<LostOrderEventInput['reasonCode']>('out_of_stock');
  const [lostBoxes, setLostBoxes] = useState('20');
  const [lostNotes, setLostNotes] = useState('');
  const [savingLostOrder, setSavingLostOrder] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchCreditGovernanceSettings(isDemoMode).then((cfg) => {
      if (active) setCreditGovSettings(cfg);
    });
    if (!isDemoMode && isSupabaseConfigured && isPartnerCrm) {
      void supabase
        .from('marg_daily_sync_runs')
        .select('created_at')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
        .then(({ data }) => {
          if (!active || !data?.created_at) return;
          const hrs = Math.max(0, (Date.now() - new Date(data.created_at).getTime()) / 3_600_000);
          setMargSyncHoursAgo(Math.round(hrs * 10) / 10);
        });
    }
    return () => {
      active = false;
    };
  }, [isDemoMode, isPartnerCrm]);

  const selectedCustomer: Customer | null = useMemo(() => {
    if (!isPartnerCrm || !selectedCustomerId) return null;
    return customers.find((c) => c.id === selectedCustomerId) || null;
  }, [isPartnerCrm, customers, selectedCustomerId]);

  const selectedLead: Lead | null = useMemo(() => {
    if (!isAcquisition || !selectedLeadId) return null;
    return leads.find((l) => l.id === selectedLeadId) || null;
  }, [isAcquisition, leads, selectedLeadId]);

  const partnerMeta = useMemo(
    () => (selectedCustomer ? extractPartnerMeta(selectedCustomer) : null),
    [selectedCustomer],
  );

  // Saved proformas strictly scoped to active workspaceMode (zero cross-workspace mixing)
  const workspaceProformas = useMemo(
    () => filterProformasByWorkspace(leadProformas, workspaceMode),
    [leadProformas, workspaceMode],
  );

  const activeEntityProformas = useMemo(() => {
    if (isAcquisition) {
      return selectedLead
        ? workspaceProformas.filter((p) => p.leadId === selectedLead.id)
        : [];
    }
    return selectedCustomer
      ? workspaceProformas.filter((p) => p.customerId === selectedCustomer.id)
      : [];
  }, [isAcquisition, workspaceProformas, selectedLead, selectedCustomer]);

  // Rate memory:
  // - partner_crm: Partner Invoices beat Partner Proformas
  // - acquisition: STRICTLY prior Acquisition LPIs quoted to THAT SAME lead (zero Partner CRM leakage!)
  const clientRateMemory = useMemo(() => {
    if (isAcquisition) {
      return selectedLead ? buildLeadRateMemoryMap(selectedLead.id, workspaceProformas) : new Map();
    }
    return selectedCustomer
      ? buildClientRateMemoryMap(
          selectedCustomer.id,
          (invoices || []) as Invoice[],
          workspaceProformas,
        )
      : new Map();
  }, [isAcquisition, selectedLead, selectedCustomer, invoices, workspaceProformas]);

  // Document form state
  const [editingId, setEditingId] = useState('');
  const [editingRevisionNo, setEditingRevisionNo] = useState(1);
  const [proformaNumber, setProformaNumber] = useState(() =>
    nextWorkspaceProformaNumber(filterProformasByWorkspace(leadProformas, workspaceMode), workspaceMode),
  );
  const proformaNoManuallyEditedRef = useRef(false);
  const prevWorkspaceRef = useRef<ProformaWorkspaceMode>(workspaceMode);

  useEffect(() => {
    if (prevWorkspaceRef.current === workspaceMode) return;
    prevWorkspaceRef.current = workspaceMode;
    setViewMode('register');
    setDatePreset('this_month');
    setCustomFrom('');
    setCustomTo('');
    setRegisterServerRows(null);
    setRegisterTotalServerCount(undefined);
    setPartyGateOpen(false);
    setLeadGateOpen(false);
    setRateApprovalModalOpen(false);
    setPendingCloneProforma(null);
    setAlterationProforma(null);
    setConvertPiTarget(null);
    setOnboardTarget(null);
    lastSavedProformaRef.current = null;
    setSelectedCustomerId('');
    setSelectedLeadId('');
    setUnlistedProspect(null);
    setEditingId('');
    setEditingRevisionNo(1);
    proformaNoManuallyEditedRef.current = false;
    setProformaNumber(nextWorkspaceProformaNumber(filterProformasByWorkspace(leadProformas, workspaceMode), workspaceMode));
    setItems([]);
    setLastSavedProforma(null);
    setSavedDraftBanner(null);
    setHistoryOpen(false);
    setShowAdminCostCols(false);
    setServerGuardrails(new Map());
    setHighlightedRowIndex(null);
    setEditingTargetRowId(null);
    setBillDiscount({ mode: 'pct', value: 0 });
    setRemovedUndoStack([]);
    setUndoBannerEntry(null);
    setReverseRateRowId(null);
    setSchemePickerRowId(null);
    setBillDiscountOpen(false);
    setCopyProformaOpen(false);
    setGstSummaryOpen(false);
    setShareHubOpen(false);
    setCheatSheetOpen(false);
  }, [workspaceMode, leadProformas]);
  const [status, setStatus] = useState<ProformaStatus>('Draft');
  const [taxType, setTaxType] = useState<'CGST_SGST' | 'IGST'>('IGST');
  const [validityDays, setValidityDays] = useState(7);
  const [paymentTerms, setPaymentTerms] = useState('100% Advance via RTGS / NEFT prior to dispatch');
  const [notes, setNotes] = useState(
    'Goods dispatched within 24 hrs via VRL / TCI Express from Chandigarh Hub. Rates valid for stated validity period.',
  );

  const [billToFirm, setBillToFirm] = useState('');
  const [billToContact, setBillToContact] = useState('');
  const [billToPhone, setBillToPhone] = useState('');
  const [billToAddress, setBillToAddress] = useState('');
  const [billToDistrict, setBillToDistrict] = useState('');
  const [billToState, setBillToState] = useState('');
  const [billToGstin, setBillToGstin] = useState('');
  const [billToDl20b, setBillToDl20b] = useState('');
  const [billToDl21b, setBillToDl21b] = useState('');

  const [items, setItems] = useState<PartnerProformaRow[]>([]);
  const [manualFreeRows, setManualFreeRows] = useState<Set<string>>(new Set());

  const [freightAmount, setFreightAmount] = useState(0);
  const [freightGstPct, setFreightGstPct] = useState(0);
  const [freightNote, setFreightNote] = useState('');
  const [freightHighlighted, setFreightHighlighted] = useState(false);

  // UI toggles
  const [showBillingDetails, setShowBillingDetails] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyScope, setHistoryScope] = useState<'client' | 'all'>('client');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletedIdsLocal, setDeletedIdsLocal] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [savedDraftBanner, setSavedDraftBanner] = useState<SavedDraftPayload | null>(null);
  const [lastSavedProforma, setLastSavedProforma] = useState<LeadProforma | null>(null);
  const lastSavedProformaRef = useRef<LeadProforma | null>(null);
  const [convertPiTarget, setConvertPiTarget] = useState<LeadProforma | null>(null);
  const [onboardTarget, setOnboardTarget] = useState<{
    lead: Lead;
    proforma: LeadProforma | null;
  } | null>(null);

  useEffect(() => {
    lastSavedProformaRef.current = lastSavedProforma;
  }, [lastSavedProforma]);

  // Inline Marg-style product picker state
  const [addSearch, setAddSearch] = useState('');
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [addDropdownStyle, setAddDropdownStyle] = useState<React.CSSProperties | null>(null);
  const [margModalOpen, setMargModalOpen] = useState(false);
  const [margInitialQuery, setMargInitialQuery] = useState('');
  const [autoOpenNextItem, setAutoOpenNextItem] = useState(true);
  const [margSavePromptOpen, setMargSavePromptOpen] = useState(false);

  // Marg 4-mode keyboard engine & power shortcut state
  const [highlightedRowIndex, setHighlightedRowIndex] = useState<number | null>(null);
  const [editingTargetRowId, setEditingTargetRowId] = useState<string | null>(null);
  const [removedUndoStack, setRemovedUndoStack] = useState<RemovedRowUndoEntry[]>([]);
  const [undoBannerEntry, setUndoBannerEntry] = useState<RemovedRowUndoEntry | null>(null);
  const [billDiscount, setBillDiscount] = useState<BillDiscountSpec>({ mode: 'pct', value: 0 });
  const [reverseRateRowId, setReverseRateRowId] = useState<string | null>(null);
  const [schemePickerRowId, setSchemePickerRowId] = useState<string | null>(null);
  const [billDiscountOpen, setBillDiscountOpen] = useState(false);
  const [copyProformaOpen, setCopyProformaOpen] = useState(false);
  const [gstSummaryOpen, setGstSummaryOpen] = useState(false);
  const [shareHubOpen, setShareHubOpen] = useState(false);
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);

  // Broadcast active Billing Sheet sticky bottom bar state to Floating AI Assistant
  useEffect(() => {
    const active = viewMode === 'sheet';
    if (typeof document !== 'undefined') {
      document.body.dataset.proformaSheetActive = active ? 'true' : 'false';
      window.dispatchEvent(new CustomEvent('madrosc:proforma-sheet-bar', { detail: { active } }));
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.dataset.proformaSheetActive = 'false';
        window.dispatchEvent(new CustomEvent('madrosc:proforma-sheet-bar', { detail: { active: false } }));
      }
    };
  }, [viewMode]);

  const handleTriggerCurrentSheetConvert = async () => {
    if (status === 'Converted' || status === 'Cancelled') return;
    if (!editingId || hasUnsavedChanges) {
      const savedOk = await handleSave();
      if (!savedOk) return;
    }
    const targetPf =
      lastSavedProformaRef.current ||
      lastSavedProforma ||
      workspaceProformas.find((p) => p.id === editingId) ||
      null;
    if (!targetPf || !canConvertProformaRecord(targetPf)) {
      addToast('Save a non-cancelled, non-converted Proforma with ≥ 1 SKU before converting.', 'error');
      return;
    }
    if (isPartnerCrm) {
      setConvertPiTarget(targetPf);
      return;
    }
    const targetLead =
      selectedLead ||
      (targetPf.leadId ? leads.find((l) => l.id === targetPf.leadId) || null : null);
    if (!targetLead) {
      addToast('Select or save an Acquisition Lead (rather than walk-in prospect) before onboarding.', 'error');
      return;
    }
    setOnboardTarget({ lead: targetLead, proforma: targetPf });
  };

  // Paginated Supabase Register Loader (avoids PostgREST 1,000-row cap via date bounds + .range)
  const registerDateBounds = useMemo(
    () => getRegisterDateBounds(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  );

  useEffect(() => {
    if (viewMode !== 'register' || isDemoMode) {
      setRegisterServerRows(null);
      return;
    }
    let active = true;
    setRegisterLoading(true);
    void fetchProformaRegisterWindowFromDb({
      isDemo: false,
      workspaceMode,
      fromIso: registerDateBounds.fromIso,
      toIso: registerDateBounds.toIso,
      fetchAllInWindow: true,
    })
      .then((res) => {
        if (!active) return;
        setRegisterServerRows(res.rows);
        setRegisterTotalServerCount(res.totalCount);
      })
      .catch(() => {
        if (active) setRegisterServerRows(null);
      })
      .finally(() => {
        if (active) setRegisterLoading(false);
      });
    return () => {
      active = false;
    };
  }, [viewMode, isDemoMode, workspaceMode, registerDateBounds.fromIso, registerDateBounds.toIso, leadProformas]);

  const mergedRegisterProformas = useMemo(() => {
    if (isDemoMode || !registerServerRows) {
      return filterProformasByWorkspace(leadProformas, workspaceMode).filter(
        (p) => !deletedIdsLocal.has(p.id),
      );
    }
    const byId = new Map<string, LeadProforma>();
    for (const r of filterProformasByWorkspace(registerServerRows, workspaceMode)) {
      if (!r.deletedAt) byId.set(r.id, r);
    }
    for (const p of filterProformasByWorkspace(leadProformas, workspaceMode)) {
      if (p.deletedAt) {
        byId.delete(p.id);
      } else {
        byId.set(p.id, p);
      }
    }
    for (const id of Array.from(deletedIdsLocal)) {
      byId.delete(id);
    }
    return Array.from(byId.values());
  }, [isDemoMode, registerServerRows, leadProformas, workspaceMode, deletedIdsLocal]);

  // Dirty-state signature for Unsaved Changes protection (Back / Esc)
  const [cleanBaselineSig, setCleanBaselineSig] = useState<string>('');
  const pendingBaselineSyncRef = useRef(true);

  // Refs for Marg-style keyboard navigation
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const addContainerRef = useRef<HTMLDivElement | null>(null);
  const addDropdownRef = useRef<HTMLDivElement | null>(null);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const freeRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rateRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const discRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const gstRefs = useRef<Record<string, HTMLSelectElement | null>>({});
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
  const freightSectionRef = useRef<HTMLDivElement | null>(null);
  const freightInputRef = useRef<HTMLInputElement | null>(null);
  const freightGstRef = useRef<HTMLSelectElement | null>(null);
  const freightNoteRef = useRef<HTMLInputElement | null>(null);
  const saveBtnRef = useRef<HTMLButtonElement | null>(null);

  // Click-outside close for inline product dropdown
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        addContainerRef.current &&
        !addContainerRef.current.contains(target) &&
        !(addDropdownRef.current && addDropdownRef.current.contains(target))
      ) {
        setAddMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Portal positioning for inline product dropdown (prevents clipping by overflow-x-auto table)
  const updateAddDropdownPosition = useCallback(() => {
    const anchor = addInputRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 460), window.innerWidth - 16);
    let left = rect.left;
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - width - 8);
    }
    const spaceBelow = window.innerHeight - rect.bottom - 14;
    const spaceAbove = rect.top - 14;
    const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;

    if (openUpward) {
      setAddDropdownStyle({
        position: 'fixed',
        left,
        bottom: window.innerHeight - rect.top + 6,
        width,
        zIndex: 85,
      });
    } else {
      setAddDropdownStyle({
        position: 'fixed',
        left,
        top: rect.bottom + 6,
        width,
        zIndex: 85,
      });
    }
  }, []);

  useEffect(() => {
    if (!addMenuOpen) {
      setAddDropdownStyle(null);
      return;
    }
    updateAddDropdownPosition();
    const onMove = () => updateAddDropdownPosition();
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [addMenuOpen, updateAddDropdownPosition, addSearch, items.length]);

  const jumpToFreight = useCallback(() => {
    freightSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFreightHighlighted(true);
    window.setTimeout(() => {
      freightInputRef.current?.focus();
      freightInputRef.current?.select();
    }, 80);
    window.setTimeout(() => setFreightHighlighted(false), 1800);
  }, []);

  // Ensure next PI / LPI number checks ALL DB rows strictly scoped by workspaceMode
  useEffect(() => {
    if (editingId || paramProformaId || proformaNoManuallyEditedRef.current) return;
    let active = true;
    void fetchNextAvailableProformaNumberFromDb(isDemoMode, workspaceMode).then((nextNo) => {
      if (active && !editingId && !proformaNoManuallyEditedRef.current) {
        setProformaNumber(nextNo);
      }
    });
    return () => {
      active = false;
    };
  }, [editingId, paramProformaId, isDemoMode, workspaceMode, workspaceProformas.length]);

  const resetForCustomer = useCallback(
    (cust: Customer | null) => {
      setSelectedLeadId('');
      setEditingId('');
      setEditingRevisionNo(1);
      proformaNoManuallyEditedRef.current = false;
      setProformaNumber(nextWorkspaceProformaNumber(workspaceProformas, 'partner_crm'));
      void fetchNextAvailableProformaNumberFromDb(isDemoMode, 'partner_crm').then((nextNo) => {
        if (!proformaNoManuallyEditedRef.current) setProformaNumber(nextNo);
      });
      setStatus('Draft');
      setItems([]);
      setManualFreeRows(new Set());
      setHighlightedRowIndex(null);
      setEditingTargetRowId(null);
      setBillDiscount({ mode: 'pct', value: 0 });
      setFreightAmount(0);
      setFreightGstPct(0);
      setFreightNote('');
      setLastSavedProforma(null);
      pendingBaselineSyncRef.current = true;
      setValidityDays(7);
      setPaymentTerms('As per agreed franchise credit terms (NEFT / RTGS)');

      if (!cust) {
        setBillToFirm('');
        setBillToContact('');
        setBillToPhone('');
        setBillToAddress('');
        setBillToDistrict('');
        setBillToState('');
        setBillToGstin('');
        setBillToDl20b('');
        setBillToDl21b('');
        setTaxType('IGST');
        return;
      }

      const meta = extractPartnerMeta(cust);
      const gst = meta.gstin || cust.gstin || '';
      const st = cust.state || '';
      setBillToFirm(cust.firmName || cust.name);
      setBillToContact(cust.personName || 'Proprietor');
      setBillToPhone(cust.contact || cust.phone || '');
      setBillToAddress([meta.city, cust.district, cust.state, meta.pincode].filter(Boolean).join(', '));
      setBillToDistrict(cust.district || '');
      setBillToState(st);
      setBillToGstin(gst);
      setBillToDl20b(meta.dl20bExpiry ? `Valid till ${meta.dl20bExpiry}` : '');
      setBillToDl21b(meta.dl21bExpiry ? `Valid till ${meta.dl21bExpiry}` : '');
      setTaxType(detectTaxTypeForSupply(company, st, gst));
      if (meta.preferredTransport || meta.transportRemark) {
        const autoFreight = [
          meta.preferredTransport,
          meta.transportRemark ? meta.transportRemark.replace(/\n+/g, ' / ') : '',
        ]
          .filter(Boolean)
          .join(' — ');
        setFreightNote(autoFreight.slice(0, 160));
      }

      // Check workspace-isolated local draft
      try {
        const key = `${DRAFT_STORAGE_PREFIX}:partner_crm:${user?.id || 'anon'}:${cust.id}`;
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as SavedDraftPayload;
          if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
            setSavedDraftBanner(parsed);
          } else {
            setSavedDraftBanner(null);
          }
        } else {
          setSavedDraftBanner(null);
        }
      } catch {
        setSavedDraftBanner(null);
      }
    },
    [company, isDemoMode, workspaceProformas, user?.id],
  );

  const resetForLead = useCallback(
    (lead: Lead | null) => {
      setSelectedCustomerId('');
      setEditingId('');
      setEditingRevisionNo(1);
      proformaNoManuallyEditedRef.current = false;
      setProformaNumber(nextWorkspaceProformaNumber(workspaceProformas, 'acquisition'));
      void fetchNextAvailableProformaNumberFromDb(isDemoMode, 'acquisition').then((nextNo) => {
        if (!proformaNoManuallyEditedRef.current) setProformaNumber(nextNo);
      });
      setStatus('Draft');
      setManualFreeRows(new Set());
      setHighlightedRowIndex(null);
      setEditingTargetRowId(null);
      setBillDiscount({ mode: 'pct', value: 0 });
      setFreightAmount(0);
      setFreightGstPct(0);
      setFreightNote('');
      setLastSavedProforma(null);
      pendingBaselineSyncRef.current = true;
      setValidityDays(7);
      setPaymentTerms('100% Advance via RTGS / NEFT prior to dispatch');

      if (!lead) {
        setItems([]);
        setSavedDraftBanner(null);
        setBillToFirm('');
        setBillToContact('');
        setBillToPhone('');
        setBillToAddress('');
        setBillToDistrict('');
        setBillToState('');
        setBillToGstin('');
        setBillToDl20b('');
        setBillToDl21b('');
        setTaxType('IGST');
        return;
      }

      const gst = lead.gstin || '';
      const st = lead.state || '';
      setBillToFirm(lead.firmName || lead.contactPerson);
      setBillToContact(lead.contactPerson || 'Proprietor');
      setBillToPhone(lead.phoneNormalized || lead.phone || '');
      setBillToAddress([lead.cityTown, lead.district, lead.state].filter(Boolean).join(', '));
      setBillToDistrict(lead.district || lead.cityTown || '');
      setBillToState(st);
      setBillToGstin(gst);
      setBillToDl20b(
        lead.licenseReadiness === 'Both Valid'
          ? 'DL Verified'
          : lead.licenseReadiness === 'In Process'
            ? 'DL In Process'
            : '',
      );
      setBillToDl21b('');
      setTaxType(detectTaxTypeForSupply(company, st, gst));

      // Pre-populate pitched SKUs queued from Acquisition Call Mode (always keep qtyInput: null)
      const cartProducts = proformaCartByLead[lead.id] || [];
      if (cartProducts.length > 0) {
        const leadMem = buildLeadRateMemoryMap(lead.id, workspaceProformas);
        setItems(
          cartProducts.map((prod) => {
            const appRate =
              appProductRateMap.get(`id:${prod.id}`) ||
              appProductRateMap.get(`name:${normProductKey(prod.brandName)}`) ||
              0;
            const prev = lookupClientPreviousRate(leadMem, prod.id, prod.brandName);
            return createPartnerRowFromProduct({
              rowId: makeRowId(),
              product: prod,
              appProductRate: appRate,
              clientMemory: prev,
            });
          }),
        );
        setSavedDraftBanner(null);
        return;
      }

      setItems([]);
      try {
        const key = `${DRAFT_STORAGE_PREFIX}:acquisition:${user?.id || 'anon'}:${lead.id}`;
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as SavedDraftPayload;
          if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
            setSavedDraftBanner(parsed);
          } else {
            setSavedDraftBanner(null);
          }
        } else {
          setSavedDraftBanner(null);
        }
      } catch {
        setSavedDraftBanner(null);
      }
    },
    [company, isDemoMode, workspaceProformas, user?.id, proformaCartByLead, appProductRateMap],
  );

  const resetForUnlistedProspect = useCallback(
    (prospect: UnlistedProspectDraft) => {
      setEditingId('');
      setEditingRevisionNo(1);
      proformaNoManuallyEditedRef.current = false;
      setProformaNumber(nextWorkspaceProformaNumber(workspaceProformas, workspaceMode));
      void fetchNextAvailableProformaNumberFromDb(isDemoMode, workspaceMode).then((nextNo) => {
        if (!proformaNoManuallyEditedRef.current) setProformaNumber(nextNo);
      });
      setStatus('Draft');
      setItems([]);
      setManualFreeRows(new Set());
      setHighlightedRowIndex(null);
      setEditingTargetRowId(null);
      setBillDiscount({ mode: 'pct', value: 0 });
      setFreightAmount(0);
      setFreightGstPct(0);
      setFreightNote('');
      setLastSavedProforma(null);
      setSavedDraftBanner(null);
      pendingBaselineSyncRef.current = true;
      setValidityDays(7);
      setPaymentTerms(
        isAcquisition
          ? '100% Advance via RTGS / NEFT prior to dispatch'
          : 'As per agreed franchise credit terms (NEFT / RTGS)',
      );
      setSelectedCustomerId('');
      setSelectedLeadId('');
      setUnlistedProspect(prospect);
      setBillToFirm(prospect.firmName);
      setBillToContact('Proprietor');
      setBillToPhone(prospect.phone || '');
      setBillToAddress([prospect.city, prospect.state].filter(Boolean).join(', '));
      setBillToDistrict(prospect.city || '');
      setBillToState(prospect.state || '');
      setBillToGstin(prospect.gstin || '');
      setBillToDl20b('');
      setBillToDl21b('');
      setTaxType(detectTaxTypeForSupply(company, prospect.state || '', prospect.gstin || ''));
    },
    [company, isDemoMode, isAcquisition, workspaceMode, workspaceProformas],
  );

  const loadExistingProforma = useCallback(
    (p: LeadProforma, duplicate = false) => {
      setViewMode('sheet');
      if (isAcquisition) {
        setSelectedCustomerId('');
        if (p.leadId) {
          setSelectedLeadId(p.leadId);
          setUnlistedProspect(null);
        } else {
          setSelectedLeadId('');
          setUnlistedProspect({
            firmName: p.billToFirm || 'Prospect',
            city: p.billToDistrict || '',
            state: p.billToState || '',
            phone: p.billToPhone || '',
            gstin: p.billToGstin || '',
          });
        }
      } else {
        setSelectedLeadId('');
        if (p.customerId) {
          setSelectedCustomerId(p.customerId);
          setUnlistedProspect(null);
        } else {
          setSelectedCustomerId('');
          setUnlistedProspect({
            firmName: p.billToFirm || 'Prospect',
            city: p.billToDistrict || '',
            state: p.billToState || '',
            phone: p.billToPhone || '',
            gstin: p.billToGstin || '',
          });
        }
      }
      setEditingId(duplicate ? '' : p.id);
      setEditingRevisionNo(duplicate ? 1 : p.revisionNo || 1);
      proformaNoManuallyEditedRef.current = !duplicate;
      setProformaNumber(
        duplicate ? nextWorkspaceProformaNumber(workspaceProformas, workspaceMode) : p.proformaNumber,
      );
      if (duplicate) {
        void fetchNextAvailableProformaNumberFromDb(isDemoMode, workspaceMode).then((nextNo) => {
          if (!proformaNoManuallyEditedRef.current) setProformaNumber(nextNo);
        });
      }
      const parsedNotes = parseBillDiscountFromNotes(p.notes);
      setStatus(duplicate ? 'Draft' : p.status);
      setTaxType(p.taxType || 'IGST');
      setValidityDays(p.validityDays || 7);
      setPaymentTerms(p.paymentTerms || '');
      setNotes(parsedNotes.cleanNotes);
      setBillDiscount(parsedNotes.spec);
      setHighlightedRowIndex(null);
      setEditingTargetRowId(null);
      setBillToFirm(p.billToFirm || '');
      setBillToContact(p.billToContact || '');
      setBillToPhone(p.billToPhone || '');
      setBillToAddress(p.billToAddress || '');
      setBillToDistrict(p.billToDistrict || '');
      setBillToState(p.billToState || '');
      setBillToGstin(p.billToGstin || '');
      setBillToDl20b(p.billToDl20b || '');
      setBillToDl21b(p.billToDl21b || '');
      setFreightAmount(Number(p.freightAmount) || 0);
      setFreightGstPct(Number(p.freightGstPct) || 0);
      setFreightNote(p.freightNote || '');
      setSavedDraftBanner(null);
      setLastSavedProforma(duplicate ? null : p);
      pendingBaselineSyncRef.current = true;
      setItems(
        (p.items || []).map((it) =>
          recalcPartnerRow({
            ...it,
            rowId: makeRowId(),
            qtyInput: it.qty > 0 ? it.qty : null,
            rateSource: 'rate_list',
            rateListPrice: Number(it.standardRate) || Number(it.appliedRate) || 0,
          }),
        ),
      );
      setHistoryOpen(false);
    },
    [isAcquisition, workspaceProformas, workspaceMode, isDemoMode],
  );

  // Hydrate once on URL change (strictly workspace-isolated; waits for async proformas load)
  useEffect(() => {
    if (paramProformaId) {
      const targetKey = `${workspaceMode}:${paramProformaId}:${paramClone ? 'clone' : 'edit'}`;
      if (hydratedParamProformaKeyRef.current === targetKey) return;
      const found = workspaceProformas.find((p) => p.id === paramProformaId);
      if (found) {
        hydratedParamProformaKeyRef.current = targetKey;
        loadExistingProforma(found, paramClone);
        setViewMode('sheet');
        if (paramClone) {
          window.setTimeout(() => addInputRef.current?.focus(), 100);
        }
      }
      return;
    }
    hydratedParamProformaKeyRef.current = '';
    if (isPartnerCrm && paramCustomerId && customers.length > 0) {
      const cust = customers.find((c) => c.id === paramCustomerId) || null;
      if (cust) {
        setSelectedCustomerId(cust.id);
        setUnlistedProspect(null);
        resetForCustomer(cust);
        setViewMode('sheet');
        window.setTimeout(() => addInputRef.current?.focus(), 100);
        return;
      }
    }
    if (isAcquisition && paramLeadId && leads.length > 0) {
      const lead = leads.find((l) => l.id === paramLeadId) || null;
      if (lead) {
        setSelectedLeadId(lead.id);
        setUnlistedProspect(null);
        resetForLead(lead);
        setViewMode('sheet');
        window.setTimeout(() => addInputRef.current?.focus(), 100);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramProformaId, paramClone, paramCustomerId, paramLeadId, customers.length > 0, leads.length > 0, workspaceProformas, workspaceMode]);

  // Auto-save working draft to workspace-scoped localStorage key
  const activeEntityId = isAcquisition ? selectedLeadId : selectedCustomerId;

  useEffect(() => {
    if (!activeEntityId || items.length === 0 || editingId) return;
    try {
      const key = `${DRAFT_STORAGE_PREFIX}:${workspaceMode}:${user?.id || 'anon'}:${activeEntityId}`;
      const payload: SavedDraftPayload = {
        savedAt: new Date().toISOString(),
        customerId: isPartnerCrm ? selectedCustomerId : undefined,
        leadId: isAcquisition ? selectedLeadId : undefined,
        proformaNumber,
        status,
        taxType,
        validityDays,
        paymentTerms,
        notes,
        freightAmount,
        freightGstPct,
        freightNote,
        billDiscount,
        items,
      };
      localStorage.setItem(key, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }, [
    activeEntityId,
    workspaceMode,
    isPartnerCrm,
    isAcquisition,
    selectedCustomerId,
    selectedLeadId,
    user?.id,
    editingId,
    proformaNumber,
    status,
    taxType,
    validityDays,
    paymentTerms,
    notes,
    freightAmount,
    freightGstPct,
    freightNote,
    billDiscount,
    items,
  ]);

  // Server-side guardrail evaluation for partner_crm only (NEVER exposed in acquisition)
  useEffect(() => {
    if (isAcquisition || items.length === 0) {
      setServerGuardrails(new Map());
      return;
    }
    // Skip redundant server calls if Super Admin already has full local cost signals via direct PO read
    if (isSuperAdmin && costSignals.signals.length > 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      void evaluateProformaGuardrailsOnServer({
        isSuperAdmin,
        isDemoMode,
        lines: items.map((row) => ({
          rowId: row.rowId,
          productId: row.productId,
          brandName: row.brandName,
          appliedRate: row.appliedRate,
          discountPct: row.discountPct,
        })),
      }).then((map) => setServerGuardrails(map));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [isAcquisition, items, isSuperAdmin, isDemoMode, costSignals.signals.length]);

  const lookupCostSignal = useCallback(
    (productId: string, brandName: string): ProductCostSignal | null => {
      if (isAcquisition) return null;
      if (productId && costSignals.byProductId.has(productId)) {
        return costSignals.byProductId.get(productId) || null;
      }
      const bk = normProductKey(brandName);
      if (bk && costSignals.byBrandKey.has(bk)) {
        return costSignals.byBrandKey.get(bk) || null;
      }
      return null;
    },
    [isAcquisition, costSignals],
  );

  // Guardrail evaluation per row (disabled in acquisition for strict trade-secret firewall)
  const rowEvaluations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateRowGuardrail>>();
    for (const row of items) {
      const sig = isPartnerCrm ? lookupCostSignal(row.productId, row.brandName) : null;
      const srv = isPartnerCrm ? serverGuardrails.get(row.rowId) || null : null;
      map.set(
        row.rowId,
        evaluateRowGuardrail({
          appliedRate: row.appliedRate,
          discountPct: row.discountPct,
          qtyInput: row.qtyInput,
          freeQty: row.freeQty,
          costSignal: sig,
          serverResult: srv,
          isSuperAdmin: isPartnerCrm && isSuperAdmin,
        }),
      );
    }
    return map;
  }, [items, isPartnerCrm, lookupCostSignal, serverGuardrails, isSuperAdmin]);

  // Totals (includes optional F4 bill-level cash discount)
  const totals = useMemo(
    () =>
      computePartnerProformaTotals({
        items,
        taxType,
        freightAmount,
        freightGstPct,
        billDiscount,
      }),
    [items, taxType, freightAmount, freightGstPct, billDiscount],
  );

  // Auto-scroll highlighted Mode 3 row into view & auto-clear 5s undo banner
  useEffect(() => {
    if (highlightedRowIndex === null) return;
    const row = items[highlightedRowIndex];
    if (row && rowRefs.current[row.rowId]) {
      rowRefs.current[row.rowId]?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedRowIndex, items]);

  useEffect(() => {
    if (!undoBannerEntry) return;
    const timer = window.setTimeout(() => setUndoBannerEntry(null), 5000);
    return () => window.clearTimeout(timer);
  }, [undoBannerEntry]);

  // Duplicate SKUs & summary risk counts
  const riskCounts = useMemo(() => {
    let lossCount = 0;
    let lowMarginCount = 0;
    let costIncreasedCount = 0;
    let missingQtyCount = 0;
    let aboveMrpCount = 0;
    const seen = new Map<string, number>();

    for (const row of items) {
      const ev = rowEvaluations.get(row.rowId);
      if (ev?.status === 'loss') lossCount += 1;
      if (ev?.status === 'low_margin') lowMarginCount += 1;
      if (ev?.costIncreased) costIncreasedCount += 1;
      if (!row.qtyInput || row.qtyInput <= 0) missingQtyCount += 1;
      if (row.mrp && row.mrp > 0 && row.appliedRate > row.mrp + 0.01) aboveMrpCount += 1;
      const k = row.productId || normProductKey(row.brandName);
      seen.set(k, (seen.get(k) || 0) + 1);
    }
    const duplicateKeys = new Set(Array.from(seen.entries()).filter(([, c]) => c > 1).map(([k]) => k));
    return { lossCount, lowMarginCount, costIncreasedCount, missingQtyCount, aboveMrpCount, duplicateKeys };
  }, [items, rowEvaluations]);

  // Smart product autocomplete
  const filteredProducts = useMemo(() => {
    const q = addSearch.trim();
    const list = q ? searchProductsSmart(effectiveCatalog, q).map((m) => m.item) : effectiveCatalog;
    return list.slice(0, 28);
  }, [effectiveCatalog, addSearch]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [addSearch, filteredProducts.length]);

  const resolveCatalogListRate = useCallback(
    (p: PitchCatalogProduct): number =>
      Number(p.pts) > 0
        ? Number(p.pts)
        : Number(p.ptr) > 0
          ? Number(p.ptr)
          : appProductRateMap.get(`id:${p.id}`) ||
            appProductRateMap.get(`name:${normProductKey(p.brandName)}`) ||
            0,
    [appProductRateMap],
  );

  // Dirty-state signature for Unsaved Changes protection
  const currentFormSignature = useMemo(
    () =>
      JSON.stringify({
        workspaceMode,
        selectedCustomerId,
        selectedLeadId,
        billToFirm,
        billToGstin,
        taxType,
        validityDays,
        paymentTerms,
        notes,
        freightAmount,
        freightGstPct,
        freightNote,
        billDiscount,
        status,
        items: items.map((r) => ({
          productId: r.productId,
          brandName: r.brandName,
          qtyInput: r.qtyInput,
          freeQty: r.freeQty,
          mrp: r.mrp,
          appliedRate: r.appliedRate,
          discountPct: r.discountPct,
          gstPct: r.gstPct,
        })),
      }),
    [
      workspaceMode,
      selectedCustomerId,
      selectedLeadId,
      billToFirm,
      billToGstin,
      taxType,
      validityDays,
      paymentTerms,
      notes,
      freightAmount,
      freightGstPct,
      freightNote,
      billDiscount,
      status,
      items,
    ],
  );

  useEffect(() => {
    if (pendingBaselineSyncRef.current) {
      pendingBaselineSyncRef.current = false;
      setCleanBaselineSig(currentFormSignature);
    }
  }, [currentFormSignature]);

  const hasUnsavedChanges = useMemo(
    () =>
      viewMode === 'sheet' &&
      Boolean(cleanBaselineSig) &&
      currentFormSignature !== cleanBaselineSig,
    [viewMode, cleanBaselineSig, currentFormSignature],
  );

  const applyPartyDetailsOnly = useCallback(
    (cust: Customer) => {
      const meta = extractPartnerMeta(cust);
      const gst = meta.gstin || cust.gstin || '';
      const st = cust.state || '';
      setSelectedCustomerId(cust.id);
      setUnlistedProspect(null);
      setBillToFirm(cust.firmName || cust.name);
      setBillToContact(cust.personName || 'Proprietor');
      setBillToPhone(cust.contact || cust.phone || '');
      setBillToAddress([meta.city, cust.district, cust.state, meta.pincode].filter(Boolean).join(', '));
      setBillToDistrict(cust.district || '');
      setBillToState(st);
      setBillToGstin(gst);
      setBillToDl20b(meta.dl20bExpiry ? `Valid till ${meta.dl20bExpiry}` : '');
      setBillToDl21b(meta.dl21bExpiry ? `Valid till ${meta.dl21bExpiry}` : '');
      setTaxType(detectTaxTypeForSupply(company, st, gst));
      if (!freightNote.trim() && (meta.preferredTransport || meta.transportRemark)) {
        const autoFreight = [
          meta.preferredTransport,
          meta.transportRemark ? meta.transportRemark.replace(/\n+/g, ' / ') : '',
        ]
          .filter(Boolean)
          .join(' — ');
        setFreightNote(autoFreight.slice(0, 160));
      }
      setSearchParams({ customerId: cust.id }, { replace: true });
    },
    [company, freightNote, setSearchParams],
  );

  const applyProspectDetailsOnly = useCallback(
    (prospect: UnlistedProspectDraft) => {
      setSelectedCustomerId('');
      setUnlistedProspect(prospect);
      setBillToFirm(prospect.firmName);
      setBillToContact('Proprietor');
      setBillToPhone(prospect.phone || '');
      setBillToAddress([prospect.city, prospect.state].filter(Boolean).join(', '));
      setBillToDistrict(prospect.city || '');
      setBillToState(prospect.state || '');
      setBillToGstin(prospect.gstin || '');
      setBillToDl20b('');
      setBillToDl21b('');
      setTaxType(detectTaxTypeForSupply(company, prospect.state || '', prospect.gstin || ''));
      setSearchParams({}, { replace: true });
    },
    [company, setSearchParams],
  );

  const handleGateSelectCustomer = useCallback(
    (cust: Customer) => {
      setPartyGateOpen(false);
      if (partyGateMode === 'clone_new_party' && pendingCloneProforma) {
        const cloneSrc = pendingCloneProforma;
        setPendingCloneProforma(null);
        loadExistingProforma(cloneSrc, true);
        applyPartyDetailsOnly(cust);
        pendingBaselineSyncRef.current = false;
        window.setTimeout(() => addInputRef.current?.focus(), 60);
        return;
      }
      if (partyGateMode === 'change_party' && items.length > 0) {
        applyPartyDetailsOnly(cust);
        addToast(`Party changed to ${formatPartnerDisplayName(cust.firmName || cust.name)} · Tax regime updated`, 'info');
        window.setTimeout(() => addInputRef.current?.focus(), 60);
        return;
      }
      setSelectedCustomerId(cust.id);
      setUnlistedProspect(null);
      setSearchParams({ customerId: cust.id }, { replace: true });
      resetForCustomer(cust);
      setViewMode('sheet');
      window.setTimeout(() => addInputRef.current?.focus(), 60);
    },
    [
      partyGateMode,
      pendingCloneProforma,
      items.length,
      loadExistingProforma,
      applyPartyDetailsOnly,
      addToast,
      setSearchParams,
      resetForCustomer,
    ],
  );

  const applyLeadDetailsOnly = useCallback(
    (lead: Lead) => {
      const gst = lead.gstin || '';
      const st = lead.state || '';
      setSelectedCustomerId('');
      setSelectedLeadId(lead.id);
      setUnlistedProspect(null);
      setBillToFirm(lead.firmName || lead.contactPerson);
      setBillToContact(lead.contactPerson || 'Proprietor');
      setBillToPhone(lead.phoneNormalized || lead.phone || '');
      setBillToAddress([lead.cityTown, lead.district, lead.state].filter(Boolean).join(', '));
      setBillToDistrict(lead.district || lead.cityTown || '');
      setBillToState(st);
      setBillToGstin(gst);
      setBillToDl20b(
        lead.licenseReadiness === 'Both Valid'
          ? 'DL Verified'
          : lead.licenseReadiness === 'In Process'
            ? 'DL In Process'
            : '',
      );
      setBillToDl21b('');
      setTaxType(detectTaxTypeForSupply(company, st, gst));
      setSearchParams({ leadId: lead.id }, { replace: true });
    },
    [company, setSearchParams],
  );

  const handleGateSelectLead = useCallback(
    (lead: Lead) => {
      setLeadGateOpen(false);
      if (partyGateMode === 'clone_new_party' && pendingCloneProforma) {
        const cloneSrc = pendingCloneProforma;
        setPendingCloneProforma(null);
        loadExistingProforma(cloneSrc, true);
        applyLeadDetailsOnly(lead);
        pendingBaselineSyncRef.current = false;
        window.setTimeout(() => addInputRef.current?.focus(), 60);
        return;
      }
      if (partyGateMode === 'change_party' && items.length > 0) {
        applyLeadDetailsOnly(lead);
        addToast(`Lead changed to ${lead.firmName || lead.contactPerson} · Tax regime updated`, 'info');
        window.setTimeout(() => addInputRef.current?.focus(), 60);
        return;
      }
      setSelectedLeadId(lead.id);
      setSelectedCustomerId('');
      setUnlistedProspect(null);
      setSearchParams({ leadId: lead.id }, { replace: true });
      resetForLead(lead);
      setViewMode('sheet');
      window.setTimeout(() => addInputRef.current?.focus(), 60);
    },
    [
      partyGateMode,
      pendingCloneProforma,
      items.length,
      loadExistingProforma,
      applyLeadDetailsOnly,
      addToast,
      setSearchParams,
      resetForLead,
    ],
  );

  const handleGateSelectUnlistedProspect = useCallback(
    (prospect: UnlistedProspectDraft) => {
      setPartyGateOpen(false);
      setLeadGateOpen(false);
      if (partyGateMode === 'clone_new_party' && pendingCloneProforma) {
        const cloneSrc = pendingCloneProforma;
        setPendingCloneProforma(null);
        loadExistingProforma(cloneSrc, true);
        applyProspectDetailsOnly(prospect);
        pendingBaselineSyncRef.current = false;
        window.setTimeout(() => addInputRef.current?.focus(), 60);
        return;
      }
      if (partyGateMode === 'change_party' && items.length > 0) {
        applyProspectDetailsOnly(prospect);
        addToast(`Party changed to ${prospect.firmName} · Tax regime updated`, 'info');
        window.setTimeout(() => addInputRef.current?.focus(), 60);
        return;
      }
      setSearchParams({}, { replace: true });
      resetForUnlistedProspect(prospect);
      setViewMode('sheet');
      window.setTimeout(() => addInputRef.current?.focus(), 60);
    },
    [
      partyGateMode,
      pendingCloneProforma,
      items.length,
      loadExistingProforma,
      applyProspectDetailsOnly,
      addToast,
      setSearchParams,
      resetForUnlistedProspect,
    ],
  );

  const returnToRegisterNow = useCallback(() => {
    setUnsavedPromptOpen(false);
    setMargSavePromptOpen(false);
    setDealHistoryTargetRow(null);
    setAddMenuOpen(false);
    setMargModalOpen(false);
    setViewMode('register');
    setSearchParams({}, { replace: true });
  }, [setSearchParams]);

  const handleBackToRegister = useCallback(() => {
    if (hasUnsavedChanges) {
      setUnsavedPromptOpen(true);
      return;
    }
    returnToRegisterNow();
  }, [hasUnsavedChanges, returnToRegisterNow]);

  const createSheetRowFromProduct = useCallback(
    (product: PitchCatalogProduct): PartnerProformaRow => {
      const rowId = makeRowId();
      const appRate =
        appProductRateMap.get(`id:${product.id}`) ||
        appProductRateMap.get(`name:${normProductKey(product.brandName)}`) ||
        0;
      const prev = lookupClientPreviousRate(clientRateMemory, product.id, product.brandName);
      return createPartnerRowFromProduct({
        rowId,
        product,
        appProductRate: appRate,
        clientMemory: prev,
      });
    },
    [appProductRateMap, clientRateMemory],
  );

  const addProductRow = (product: PitchCatalogProduct) => {
    const newRow = createSheetRowFromProduct(product);
    setItems((prevItems) => [...prevItems, newRow]);
    setAddSearch('');
    setAddMenuOpen(false);
    setMargModalOpen(false);
    setMargInitialQuery('');
    setHighlightedRowIndex(null);
    setEditingTargetRowId(null);
    // Focus blank Qty immediately — NEVER invent a default quantity
    window.setTimeout(() => {
      qtyRefs.current[newRow.rowId]?.focus();
      qtyRefs.current[newRow.rowId]?.select();
    }, 30);
  };

  const handleMargModalSelectProduct = (product: PitchCatalogProduct) => {
    if (editingTargetRowId) {
      const targetRow = items.find((r) => r.rowId === editingTargetRowId);
      setMargModalOpen(false);
      setAddMenuOpen(false);
      setMargInitialQuery('');
      setEditingTargetRowId(null);
      setHighlightedRowIndex(null);

      if (targetRow && targetRow.productId === product.id) {
        window.setTimeout(() => {
          qtyRefs.current[targetRow.rowId]?.focus();
          qtyRefs.current[targetRow.rowId]?.select();
        }, 30);
        return;
      }

      const replacement = createSheetRowFromProduct(product);
      setItems((prev) =>
        prev.map((row) => (row.rowId === editingTargetRowId ? replacement : row)),
      );
      window.setTimeout(() => {
        qtyRefs.current[replacement.rowId]?.focus();
        qtyRefs.current[replacement.rowId]?.select();
      }, 30);
      return;
    }
    addProductRow(product);
  };

  const handleMargModalSelectMultiple = (chosenProducts: PitchCatalogProduct[]) => {
    if (chosenProducts.length === 0) return;
    const newRows = chosenProducts.map((p) => createSheetRowFromProduct(p));
    setItems((prev) => [...prev, ...newRows]);
    setAddSearch('');
    setAddMenuOpen(false);
    setMargModalOpen(false);
    setMargInitialQuery('');
    setHighlightedRowIndex(null);
    setEditingTargetRowId(null);
    addToast(`Added ${newRows.length} SKUs to sheet`, 'success');
    const firstId = newRows[0]?.rowId;
    if (firstId) {
      window.setTimeout(() => {
        qtyRefs.current[firstId]?.focus();
        qtyRefs.current[firstId]?.select();
      }, 30);
    }
  };

  const updateRow = (rowId: string, patch: Partial<PartnerProformaRow>) => {
    setItems((prev) =>
      prev.map((row) => (row.rowId === rowId ? recalcPartnerRow({ ...row, ...patch }) : row)),
    );
  };

  const removeRowWithUndo = useCallback(
    (targetRow: PartnerProformaRow, index: number) => {
      const entry: RemovedRowUndoEntry = {
        row: targetRow,
        index,
        removedAt: Date.now(),
      };
      setItems((prev) => prev.filter((r) => r.rowId !== targetRow.rowId));
      setManualFreeRows((prev) => {
        const next = new Set(prev);
        next.delete(targetRow.rowId);
        return next;
      });
      setRemovedUndoStack((prev) => pushRemovedRowUndo(prev, entry));
      setUndoBannerEntry(entry);
      addToast(`Removed ${targetRow.brandName} · Press Ctrl+Z to Undo`, 'info');
    },
    [addToast],
  );

  const undoLastRemovedRow = useCallback(() => {
    setRemovedUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setItems((curr) => {
        if (curr.some((r) => r.rowId === last.row.rowId)) return curr;
        const copy = curr.slice();
        const insertAt = Math.min(Math.max(0, last.index), copy.length);
        copy.splice(insertAt, 0, last.row);
        return copy;
      });
      setUndoBannerEntry(null);
      addToast(`Restored ${last.row.brandName}`, 'success');
      window.setTimeout(() => {
        qtyRefs.current[last.row.rowId]?.focus();
        qtyRefs.current[last.row.rowId]?.select();
      }, 30);
      return prev.slice(0, -1);
    });
  }, [addToast]);

  const handleCopyPreviousItems = useCallback(
    (source: LeadProforma) => {
      if (resolveProformaWorkspace(source) !== workspaceMode) {
        addToast('Cross-workspace copy blocked by firewall.', 'error');
        return;
      }
      const clonedRows: PartnerProformaRow[] = (source.items || []).map((it) => {
        const prev = lookupClientPreviousRate(clientRateMemory, it.productId, it.brandName);
        return recalcPartnerRow({
          ...it,
          rowId: makeRowId(),
          qtyInput: it.qty > 0 ? it.qty : null,
          rateSource: prev ? (prev.source === 'invoice' ? 'last_invoice' : 'last_proforma') : 'rate_list',
          rateSourceDate: prev?.date,
          rateSourceRef: prev?.refNo,
          rateListPrice: Number(it.standardRate) || Number(it.appliedRate) || 0,
        });
      });
      setItems((prev) => [...prev, ...clonedRows]);
      setCopyProformaOpen(false);
      setHighlightedRowIndex(null);
      addToast(`Cloned ${clonedRows.length} SKU(s) from ${source.proformaNumber}`, 'success');
      const firstId = clonedRows[0]?.rowId;
      if (firstId) {
        window.setTimeout(() => {
          qtyRefs.current[firstId]?.focus();
          qtyRefs.current[firstId]?.select();
        }, 30);
      }
    },
    [workspaceMode, clientRateMemory, addToast],
  );

  const applyQtySchemeFree = (row: PartnerProformaRow) => {
    if (manualFreeRows.has(row.rowId)) return;
    if (!row.qtyInput || row.qtyInput <= 0) return;
    const defFree = computeDefaultFreeQty(row.qtyInput, row.schemeLabel);
    if (defFree !== row.freeQty) {
      updateRow(row.rowId, { freeQty: defFree });
    }
  };

  // Build persistable LeadProforma snapshot
  const buildProformaPayload = useCallback(
    (overrideStatus?: ProformaStatus) => {
      const validRows = items
        .filter((r) => r.qtyInput && r.qtyInput > 0)
        .map((r) => recalcPartnerRow(r));
      const finalTotals = computePartnerProformaTotals({
        items: validRows,
        taxType,
        freightAmount,
        freightGstPct,
        billDiscount,
      });

      const finalStatus = overrideStatus || status;
      return {
        id: editingId || undefined,
        proformaNumber: proformaNumber.trim() || nextWorkspaceProformaNumber(workspaceProformas, workspaceMode),
        workspace: workspaceMode,
        leadId: isAcquisition ? selectedLeadId || null : null,
        customerId: isPartnerCrm ? selectedCustomerId || null : null,
        entityContext: isAcquisition ? ('LEAD' as const) : ('CLIENT' as const),
        billToFirm:
          billToFirm.trim() ||
          (isAcquisition ? selectedLead?.firmName : selectedCustomer?.firmName) ||
          (isAcquisition ? 'Unnamed Prospect' : 'Unnamed Partner'),
        billToContact:
          billToContact.trim() ||
          (isAcquisition ? selectedLead?.contactPerson : selectedCustomer?.personName) ||
          'Proprietor',
        billToPhone: billToPhone.trim(),
        billToAddress: billToAddress.trim(),
        billToDistrict: billToDistrict.trim(),
        billToState: billToState.trim(),
        billToGstin: billToGstin.trim() || null,
        billToDl20b: billToDl20b.trim() || null,
        billToDl21b: billToDl21b.trim() || null,
        rateBasis: isAcquisition ? ('PTS' as const) : ('PTR' as const),
        items: validRows.map(({ rowId: _r, qtyInput: _qi, rateSource: _rs, rateSourceDate: _rd, rateSourceRef: _rr, rateListPrice: _rl, stockQty: _sq, stockStatus: _ss, ...clean }) => clean),
        subtotalAmount: finalTotals.subtotalAmount,
        freeGoodsValue: finalTotals.freeGoodsValue,
        taxableAmount: finalTotals.taxableAmount,
        taxType,
        cgstAmount: finalTotals.cgstAmount,
        sgstAmount: finalTotals.sgstAmount,
        igstAmount: finalTotals.igstAmount,
        roundOff: finalTotals.roundOff,
        grandTotal: finalTotals.grandTotal,
        freightAmount: finalTotals.freightAmount,
        freightGstPct: finalTotals.freightGstPct,
        freightGstAmount: finalTotals.freightGstAmount,
        freightNote: freightNote.trim() || null,
        validityDays: Math.max(1, Number(validityDays) || 7),
        paymentTerms: paymentTerms.trim(),
        notes: serializeBillDiscountIntoNotes(notes, billDiscount),
        status: finalStatus,
        approvalId: null,
        createdBy: actorName,
        creditLightStatus: creditTrafficLight?.effectiveLight ?? null,
        creditScore: creditTrafficLight?.creditScore ?? null,
        creditOverrideReason:
          creditOverrideEnabled && creditOverrideReason.trim()
            ? creditOverrideReason.trim()
            : null,
        creditOverrideBy: creditOverrideEnabled ? user?.id || null : null,
        creditOverrideAt: creditOverrideEnabled ? new Date().toISOString() : null,
      };
    },
    [
      items,
      taxType,
      freightAmount,
      freightGstPct,
      freightNote,
      billDiscount,
      status,
      editingId,
      proformaNumber,
      workspaceProformas,
      workspaceMode,
      isAcquisition,
      isPartnerCrm,
      selectedLeadId,
      selectedLead,
      selectedCustomerId,
      selectedCustomer,
      billToFirm,
      billToContact,
      billToPhone,
      billToAddress,
      billToDistrict,
      billToState,
      billToGstin,
      billToDl20b,
      billToDl21b,
      validityDays,
      paymentTerms,
      notes,
      actorName,
    ],
  );

  const validateBeforeOutput = (): boolean => {
    if (!billToFirm.trim()) {
      addToast(
        isAcquisition
          ? 'Please select a Lead / Prospect before saving.'
          : 'Please select a Partner / Client before saving.',
        'error',
      );
      setPartyGateMode('new');
      if (isAcquisition) {
        setLeadGateOpen(true);
      } else {
        setPartyGateOpen(true);
      }
      return false;
    }
    if (items.length === 0) {
      addToast('Add at least one product to the proforma.', 'error');
      addInputRef.current?.focus();
      return false;
    }
    if (riskCounts.missingQtyCount > 0) {
      const firstBlank = items.find((r) => !r.qtyInput || r.qtyInput <= 0);
      addToast(
        `${riskCounts.missingQtyCount} row(s) are missing quantity. Enter quantity or remove blank row.`,
        'error',
      );
      if (firstBlank) qtyRefs.current[firstBlank.rowId]?.focus();
      return false;
    }
    if (isPartnerCrm && creditTrafficLight?.blocked) {
      if (creditTrafficLight.effectiveLight === 'red') {
        addToast(
          'Credit Traffic Light is RED — Super Admin override reason is required while Shadow Mode is off.',
          'error',
        );
      } else {
        addToast(
          'Credit Traffic Light is AMBER — enter a verified Payment Promise Date or Super Admin override.',
          'error',
        );
      }
      return false;
    }
    if (isPartnerCrm && creditOverrideEnabled && !creditOverrideReason.trim()) {
      addToast('Enter a brief Super Admin override reason.', 'error');
      return false;
    }
    return true;
  };

  const handleSave = async (overrideStatus?: ProformaStatus, returnAfterSave = false): Promise<boolean> => {
    if (!validateBeforeOutput()) return false;
    setIsSaving(true);
    try {
      const payload = buildProformaPayload(overrideStatus);
      const saved = await saveLeadProforma(payload);
      setEditingId(saved.id);
      setEditingRevisionNo(saved.revisionNo || 1);
      setProformaNumber(saved.proformaNumber);
      setStatus(saved.status);
      lastSavedProformaRef.current = saved;
      setLastSavedProforma(saved);
      setSavedDraftBanner(null);
      pendingBaselineSyncRef.current = true;

      // Clear workspace-scoped localStorage draft after successful DB save
      if (activeEntityId) {
        try {
          localStorage.removeItem(
            `${DRAFT_STORAGE_PREFIX}:${workspaceMode}:${user?.id || 'anon'}:${activeEntityId}`,
          );
        } catch {
          // ignore
        }
      }

      if (isAcquisition && saved.leadId) {
        clearProformaCart(saved.leadId);
        if (!isDemoMode) {
          void logCrmActivity({
            workspace: 'leads_acquisition',
            actionType: 'proforma_generated',
            entityType: 'proforma',
            entityId: saved.id,
            entityName: saved.billToFirm,
            districtState: [saved.billToDistrict, saved.billToState].filter(Boolean).join(', ') || null,
            outcome: saved.status,
            summaryText: `${saved.proformaNumber} · ${saved.items.length} SKUs · ${formatINR(saved.grandTotal)}`,
            metadata: {
              amount_inr: saved.grandTotal,
              lead_id: saved.leadId,
              proforma_number: saved.proformaNumber,
              event: 'proforma_created',
            },
          }).catch(() => {});
        }
      } else if (isPartnerCrm && saved.customerId && !isDemoMode) {
        void logCrmActivity({
          workspace: 'partner_crm',
          actionType: 'proforma_generated',
          entityType: 'proforma',
          entityId: saved.id,
          entityName: saved.billToFirm,
          districtState: [saved.billToDistrict, saved.billToState].filter(Boolean).join(', ') || null,
          outcome: saved.status,
          summaryText: `${saved.proformaNumber} · ${saved.items.length} SKUs · ${formatINR(saved.grandTotal)}`,
          metadata: { amount_inr: saved.grandTotal },
        }).catch(() => {});
      }

      addToast(`Saved ${saved.proformaNumber} (${formatINR(saved.grandTotal)})`, 'success');
      if (returnAfterSave) {
        returnToRegisterNow();
      }
      return true;
    } catch (err: any) {
      addToast(err?.message || 'Failed to save proforma invoice.', 'error');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const buildPreviewSnapshot = (): LeadProforma => {
    const p = buildProformaPayload();
    const nowIso = new Date().toISOString();
    return {
      ...p,
      id: editingId || lastSavedProforma?.id || 'preview-temp',
      isDemo: isDemoMode,
      createdAt: lastSavedProforma?.createdAt || nowIso,
      updatedAt: nowIso,
      revisionNo: editingRevisionNo,
    };
  };

  const handleDownloadPdf = () => {
    if (!validateBeforeOutput()) return;
    const snap = buildPreviewSnapshot();
    const opened = openProformaPrintWindow({
      proforma: snap,
      company,
      isPendingApprovalWatermark: snap.status === 'Pending Approval' || (showMargins && riskCounts.lossCount > 0),
      generatedBy: actorName,
      generatedByEmail: user?.email || '',
      generatedByRole: userRole || 'executive',
    });
    if (!opened) {
      addToast('Popup blocked — allow popups for this site to download PDF.', 'error');
    }
  };

  const handleExportExcel = async () => {
    if (!validateBeforeOutput()) return;
    try {
      await exportPartnerProformaXlsx(buildPreviewSnapshot(), company);
      addToast('Excel proforma downloaded.', 'success');
    } catch {
      addToast('Could not generate Excel file.', 'error');
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!validateBeforeOutput()) return;
    const snap = buildPreviewSnapshot();
    const text = buildPartnerWhatsAppText(snap, company);
    try {
      await navigator.clipboard.writeText(text);
      if (isAcquisition && selectedLeadId) {
        void recordAcquisitionProformaActivity({
          leadId: selectedLeadId,
          proformaNumber: snap.proformaNumber,
          status: snap.status,
          grandTotal: snap.grandTotal,
          actionLabel: 'quote_sent',
        });
        if (!isDemoMode) {
          void logCrmActivity({
            workspace: 'leads_acquisition',
            actionType: 'whatsapp_sent',
            entityType: 'proforma',
            entityId: snap.id,
            entityName: snap.billToFirm,
            districtState: [snap.billToDistrict, snap.billToState].filter(Boolean).join(', ') || null,
            outcome: 'WhatsApp Quote Copied',
            summaryText: `Copied WhatsApp quote ${snap.proformaNumber} (${formatINR(snap.grandTotal)})`,
            metadata: {
              amount_inr: snap.grandTotal,
              lead_id: selectedLeadId,
              proforma_number: snap.proformaNumber,
              event: 'quote_sent',
            },
          }).catch(() => {});
        }
      }
      addToast('WhatsApp quote copied (Rate & MRP only).', 'success');
    } catch {
      addToast('Clipboard permission denied.', 'error');
    }
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await softDeleteLeadProformaInDb(
        id,
        isAcquisition ? 'Removed from Lead Quote history' : 'Removed from Partner Proforma history',
      );
      setDeletedIdsLocal((prev) => new Set(prev).add(id));
      setConfirmDeleteId(null);
      if (editingId === id) {
        if (isAcquisition) {
          resetForLead(selectedLead);
        } else {
          resetForCustomer(selectedCustomer);
        }
      }
      addToast('Proforma moved to archive.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to delete proforma.', 'error');
    }
  };

  const hasBlockingKeyboardOverlay =
    partyGateOpen ||
    leadGateOpen ||
    rateApprovalModalOpen ||
    Boolean(dealHistoryTargetRow) ||
    margModalOpen ||
    historyOpen ||
    unsavedPromptOpen ||
    margSavePromptOpen ||
    Boolean(reverseRateRowId) ||
    Boolean(schemePickerRowId) ||
    billDiscountOpen ||
    copyProformaOpen ||
    gstSummaryOpen ||
    shareHubOpen ||
    cheatSheetOpen;

  const {
    focusCell,
    focusBlankRow,
    handleRowCellKeyDown,
    handleBlankRowKeyDown,
    handleFreightKeyDown,
  } = useMargProformaKeyboard({
    enabled: viewMode === 'sheet',
    items,
    highlightedRowIndex,
    setHighlightedRowIndex,
    focusedRowId,
    autoOpenNextItem,
    addSearch,
    addMenuOpen,
    highlightedAddIdx: highlightedIdx,
    filteredQuickAddLength: filteredProducts.length,
    hasBlockingOverlay: hasBlockingKeyboardOverlay,
    hasUndoHistory: removedUndoStack.length > 0,
    refs: {
      addInputRef,
      qtyRefs,
      freeRefs,
      rateRefs,
      discRefs,
      gstRefs,
      freightInputRef,
      freightGstRef,
      freightNoteRef,
    },
    actions: {
      openItemMasterNew: (q = '') => {
        setEditingTargetRowId(null);
        setMargInitialQuery(q);
        setMargModalOpen(true);
      },
      openItemMasterForRow: (row) => {
        setEditingTargetRowId(row.rowId);
        setMargInitialQuery('');
        setMargModalOpen(true);
      },
      stepQuickAdd: (delta) => {
        setHighlightedIdx((prev) =>
          Math.max(0, Math.min(Math.max(0, filteredProducts.length - 1), prev + delta)),
        );
      },
      pickQuickAddAt: (idx) => {
        const pick = filteredProducts[idx];
        if (pick) addProductRow(pick);
      },
      closeAddMenu: () => setAddMenuOpen(false),
      clearAddSearch: () => setAddSearch(''),
      removeRowWithUndo,
      undoLastRemovedRow,
      applyQtySchemeFree,
      jumpToFreight,
      openSavePrompt: () => setMargSavePromptOpen(true),
      openDealHistory: (row) => setDealHistoryTargetRow(row),
      openSchemePicker: (row) => setSchemePickerRowId(row.rowId),
      openReverseNetRate: (row) => setReverseRateRowId(row.rowId),
      openBillDiscount: () => setBillDiscountOpen(true),
      openCopyProforma: () => setCopyProformaOpen(true),
      openGstSummary: () => setGstSummaryOpen(true),
      openShareHub: () => setShareHubOpen(true),
      openHelpCheatSheet: () => setCheatSheetOpen(true),
      triggerPdfDownload: handleDownloadPdf,
      onSheetTopLevelEscape: () => {
        if (historyOpen) {
          setHistoryOpen(false);
          return;
        }
        if (addMenuOpen) {
          setAddMenuOpen(false);
          return;
        }
        if (hasUnsavedChanges) {
          setUnsavedPromptOpen(true);
          return;
        }
        if (items.length > 0) {
          setMargSavePromptOpen(true);
        }
      },
    },
  });

  // Compliance check for selected partner (GSTIN missing is shown ONCE inside Locked Party card)
  const compliance = useMemo(() => {
    if (!selectedCustomer || !partnerMeta) return null;
    const gstOk = isValidGstin(billToGstin);
    const dl20Ok = Boolean(partnerMeta.dl20bExpiry) && !isDateExpired(partnerMeta.dl20bExpiry);
    const dl21Ok = Boolean(partnerMeta.dl21bExpiry) && !isDateExpired(partnerMeta.dl21bExpiry);
    const issues: string[] = [];
    if (billToGstin && !gstOk) issues.push('Invalid GSTIN');
    if (!partnerMeta.dl20bExpiry) issues.push('DL 20B missing');
    else if (!dl20Ok) issues.push('DL 20B expired');
    if (!partnerMeta.dl21bExpiry) issues.push('DL 21B missing');
    else if (!dl21Ok) issues.push('DL 21B expired');
    return {
      ok: issues.length === 0,
      issues,
      creditLimit: getSanctionedCreditLimit(selectedCustomer),
      outstanding: Number(selectedCustomer.outstandingBalance) || 0,
    };
  }, [selectedCustomer, partnerMeta, billToGstin]);

  const creditTrafficLight = useMemo(() => {
    if (!isPartnerCrm || !selectedCustomer) return null;
    const custInvoices = (invoices || []).filter((inv) => inv.customerId === selectedCustomer.id);
    return evaluateProformaCreditTrafficLight({
      customer: selectedCustomer,
      proformaGrandTotal: totals.grandTotal,
      customerInvoices: custInvoices,
      paymentCommitments: paymentCommitments || [],
      margSyncHoursAgo,
      settings: creditGovSettings,
      hasAdminOverride: isSuperAdmin && creditOverrideEnabled && Boolean(creditOverrideReason.trim()),
      hasVerifiedPromiseDate: Boolean(verifiedPromiseDate),
    });
  }, [
    isPartnerCrm,
    selectedCustomer,
    invoices,
    totals.grandTotal,
    paymentCommitments,
    margSyncHoursAgo,
    creditGovSettings,
    isSuperAdmin,
    creditOverrideEnabled,
    creditOverrideReason,
    verifiedPromiseDate,
  ]);

  const handleToggleShadowMode = async () => {
    if (!isSuperAdmin || togglingShadowMode) return;
    setTogglingShadowMode(true);
    try {
      const nextCfg: CreditGovernanceSettings = {
        ...creditGovSettings,
        shadowModeEnabled: !creditGovSettings.shadowModeEnabled,
      };
      await upsertCreditGovernanceSettings(nextCfg, user?.id || null);
      setCreditGovSettings(nextCfg);
      addToast(
        nextCfg.shadowModeEnabled
          ? 'Credit Traffic Light switched to Shadow Mode (warning badges only).'
          : 'Credit Traffic Light switched to Enforcement Mode (Red/Amber guard active).',
        'success',
      );
    } catch (err: any) {
      addToast(err?.message || 'Unable to save governance mode.', 'error');
    } finally {
      setTogglingShadowMode(false);
    }
  };

  const handleSaveLostOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lostBrandName.trim()) {
      addToast('Enter or choose a product name.', 'error');
      return;
    }
    setSavingLostOrder(true);
    try {
      const matchedProd = appProducts.find(
        (p) =>
          p.id === lostProductId ||
          (p.brandName || '').trim().toLowerCase() === lostBrandName.trim().toLowerCase(),
      );
      const rate =
        Number(matchedProd?.sellingRate) ||
        Number(matchedProd?.mrp) ||
        0;
      const res = await recordLostOrderEvent({
        workspace: isAcquisition ? 'acquisition' : 'partner_crm',
        customerId: isPartnerCrm ? selectedCustomerId || null : null,
        leadId: isAcquisition ? selectedLeadId || null : null,
        partyName:
          billToFirm.trim() ||
          (isAcquisition ? selectedLead?.firmName : selectedCustomer?.firmName) ||
          'Walk-in Prospect',
        productId: matchedProd?.id || null,
        brandName: lostBrandName.trim(),
        reasonCode: lostReasonCode,
        estimatedBoxes: Math.max(1, Number(lostBoxes) || 1),
        appliedRate: rate,
        notes: lostNotes.trim() || null,
        recordedBy: actorName,
        isDemo: isDemoMode,
      });
      addToast(
        `Logged missed demand: ${res.brandName} · ${res.estimatedBoxes} boxes (${formatINR(res.estimatedValue)}). Feeds Purchase Reorder Queue.`,
        'success',
      );
      setLostOrderModalOpen(false);
      setLostBrandName('');
      setLostProductId('');
      setLostNotes('');
    } catch (err: any) {
      addToast(err?.message || 'Failed to record lost demand.', 'error');
    } finally {
      setSavingLostOrder(false);
    }
  };

  const visibleHistoryList = useMemo(() => {
    const hasSelectedEntity = isAcquisition ? Boolean(selectedLead) : Boolean(selectedCustomer);
    const base = historyScope === 'client' && hasSelectedEntity ? activeEntityProformas : workspaceProformas;
    return base.filter((p) => !deletedIdsLocal.has(p.id));
  }, [isAcquisition, historyScope, selectedLead, selectedCustomer, activeEntityProformas, workspaceProformas, deletedIdsLocal]);

  const lockedPartyTerritory = useMemo(() => {
    if (isAcquisition) {
      if (selectedLead) return getLeadTerritoryFromRecord(selectedLead);
      return formatProformaTerritory(billToDistrict, billToState, unlistedProspect?.city, billToFirm);
    }
    return formatProformaTerritory(
      billToDistrict || selectedCustomer?.district,
      billToState || selectedCustomer?.state,
      selectedCustomer?.city,
      billToFirm || selectedCustomer?.firmName || selectedCustomer?.name,
    );
  }, [isAcquisition, selectedLead, unlistedProspect?.city, billToDistrict, billToState, billToFirm, selectedCustomer]);

  const selectedRowDeals = useMemo(
    () =>
      dealHistoryTargetRow
        ? getSkuDealHistoryForClient({
            workspaceMode,
            customerId: isPartnerCrm ? selectedCustomerId || null : null,
            leadId: isAcquisition ? selectedLeadId || null : null,
            firmName: billToFirm,
            productId: dealHistoryTargetRow.productId,
            brandName: dealHistoryTargetRow.brandName,
            invoices: isAcquisition ? [] : ((invoices || []) as Invoice[]),
            proformas: workspaceProformas,
            excludeProformaId: editingId || null,
            limit: 3,
          })
        : [],
    [
      dealHistoryTargetRow,
      workspaceMode,
      isPartnerCrm,
      isAcquisition,
      selectedCustomerId,
      selectedLeadId,
      billToFirm,
      invoices,
      workspaceProformas,
      editingId,
    ],
  );

  const openSelectionGate = useCallback(
    (mode: 'new' | 'change_party' | 'clone_new_party', cloneSrc: LeadProforma | null = null) => {
      setPendingCloneProforma(cloneSrc);
      setPartyGateMode(mode);
      if (isAcquisition) {
        setLeadGateOpen(true);
      } else {
        setPartyGateOpen(true);
      }
    },
    [isAcquisition],
  );

  const sharedModals = (
    <>
      {isPartnerCrm && (
        <PartySelectGateModal
          isOpen={partyGateOpen}
          customers={customers}
          invoices={(invoices || []) as Invoice[]}
          proformas={mergedRegisterProformas}
          selectedCustomerId={selectedCustomerId}
          changeNotice={
            partyGateMode === 'change_party' && items.length > 0
              ? 'Changing party will re-evaluate IGST/CGST tax regime and client rate memory.'
              : null
          }
          onSelectCustomer={handleGateSelectCustomer}
          onSelectUnlistedProspect={handleGateSelectUnlistedProspect}
          onClose={() => {
            setPartyGateOpen(false);
            setPendingCloneProforma(null);
          }}
        />
      )}

      {isAcquisition && (
        <LeadSelectGateModal
          isOpen={leadGateOpen}
          leads={leads}
          acquisitionProformas={mergedRegisterProformas}
          selectedLeadId={selectedLeadId}
          changeNotice={
            partyGateMode === 'change_party' && items.length > 0
              ? 'Changing lead will re-evaluate IGST/CGST tax regime and prior lead quotes.'
              : null
          }
          onSelectLead={handleGateSelectLead}
          onSelectUnlistedProspect={handleGateSelectUnlistedProspect}
          onClose={() => {
            setLeadGateOpen(false);
            setPendingCloneProforma(null);
          }}
        />
      )}

      {isAcquisition && selectedLead && (
        <RequestRateApprovalModal
          isOpen={rateApprovalModalOpen}
          onClose={() => setRateApprovalModalOpen(false)}
          lead={selectedLead}
          proformaId={editingId || null}
          initialProductSummary={items.map((r) => r.brandName).slice(0, 4).join(', ')}
          initialOrderValue={totals.grandTotal || selectedLead.expectedFirstOrderValue}
          onSubmitted={async (approval) => {
            if (editingId) {
              try {
                await updateLeadProformaStatus(editingId, 'Pending Approval');
                setStatus('Pending Approval');
              } catch {
                // Keep approval queued even if proforma status sync lags
              }
            }
            addToast(`Approval request queued (${approval.requestType})`, 'success');
          }}
        />
      )}

      <ProformaAlterationModal
        workspaceMode={workspaceMode}
        proforma={alterationProforma}
        linkedLead={
          isAcquisition && alterationProforma?.leadId
            ? leads.find((l) => l.id === alterationProforma.leadId) || null
            : null
        }
        company={company}
        isSuperAdmin={isSuperAdmin}
        onClose={() => setAlterationProforma(null)}
        onModify={(pf) => {
          setAlterationProforma(null);
          loadExistingProforma(pf, false);
          window.setTimeout(() => addInputRef.current?.focus(), 60);
        }}
        onDuplicateSameParty={(pf) => {
          setAlterationProforma(null);
          loadExistingProforma(pf, true);
          window.setTimeout(() => addInputRef.current?.focus(), 60);
        }}
        onDuplicateDifferentParty={(pf) => {
          setAlterationProforma(null);
          openSelectionGate('clone_new_party', pf);
        }}
        onDownloadPdf={(pf) => {
          const opened = openProformaPrintWindow({
            proforma: pf,
            company,
            isPendingApprovalWatermark: pf.status === 'Pending Approval',
            generatedBy: actorName,
            generatedByEmail: user?.email || '',
            generatedByRole: userRole || 'executive',
          });
          if (!opened) {
            addToast('Popup blocked — allow popups for this site to download PDF.', 'error');
          }
        }}
        onExportExcel={async (pf) => {
          try {
            await exportPartnerProformaXlsx(pf, company);
            addToast('Excel proforma downloaded.', 'success');
          } catch {
            addToast('Could not generate Excel file.', 'error');
          }
        }}
        onShareWhatsApp={async (pf) => {
          const text = buildPartnerWhatsAppText(pf, company);
          try {
            await navigator.clipboard.writeText(text);
            if (isAcquisition && pf.leadId) {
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
        onOpenConvertToSale={(pf) => {
          setAlterationProforma(null);
          setConvertPiTarget(pf);
        }}
        onOpenPartyLedger={(customerId) => {
          setAlterationProforma(null);
          navigate(`/ledger/${customerId}`);
        }}
        onOpenOnboardAndConvert={(pf) => {
          const targetLead = pf.leadId ? leads.find((l) => l.id === pf.leadId) || null : null;
          if (!targetLead) {
            addToast('Link this quote to an Acquisition Lead first to onboard.', 'error');
            return;
          }
          setAlterationProforma(null);
          setOnboardTarget({ lead: targetLead, proforma: pf });
        }}
        onMarkConverted={async (pf, billNo) => {
          const updated = await markLeadProformaConverted(pf.id, billNo);
          setAlterationProforma(updated);
          if (updated.customerId && !isDemoMode) {
            void logCrmActivity({
              workspace: 'partner_crm',
              actionType: 'proforma_generated',
              entityType: 'proforma',
              entityId: updated.id,
              entityName: updated.billToFirm,
              districtState: getProformaTerritoryFromRecord(updated),
              outcome: `Converted (${billNo})`,
              summaryText: `${updated.proformaNumber} converted to Marg Bill ${billNo}`,
              metadata: { amount_inr: updated.grandTotal, marg_bill_no: billNo },
            }).catch(() => {});
          }
          addToast(`Marked ${updated.proformaNumber} converted (#${billNo})`, 'success');
        }}
        onMarkSentAccepted={
          isAcquisition
            ? async (
                pf: LeadProforma,
                nextStatus: 'Sent' | 'Accepted',
                advanceStage?: AcquisitionLeadAdvanceStage | null,
              ) => {
                const updated = await updateLeadProformaStatus(pf.id, nextStatus);
                setAlterationProforma(updated);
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
              }
            : undefined
        }
        onCancelProforma={async (pf, reason) => {
          const updated = await cancelLeadProforma(pf.id, reason);
          setAlterationProforma(updated);
          addToast(`Cancelled ${updated.proformaNumber} (number preserved in Register)`, 'info');
        }}
        onDeletePermanent={async (pf) => {
          await purgeLeadProforma(pf.id);
          setDeletedIdsLocal((prev) => new Set(prev).add(pf.id));
          if (editingId === pf.id) {
            if (isAcquisition) {
              resetForLead(null);
            } else {
              resetForCustomer(null);
            }
          }
          addToast(`Permanently deleted ${pf.proformaNumber}`, 'success');
        }}
      />

      {isPartnerCrm && (
        <ConvertPiToSaleModal
          isOpen={Boolean(convertPiTarget)}
          proforma={convertPiTarget}
          onClose={() => setConvertPiTarget(null)}
          onConfirm={async (params) => {
            const res = await convertPartnerProformaToSale(params);
            if (editingId === params.proformaId) {
              setStatus('Converted');
              if (lastSavedProformaRef.current) {
                const updatedPf: LeadProforma = {
                  ...lastSavedProformaRef.current,
                  status: 'Converted',
                  margBillNo: params.margBillNo?.trim() || lastSavedProformaRef.current.margBillNo || null,
                  convertedSaleId: res.saleId,
                  convertedInvoiceId: res.invoiceId,
                  convertedCustomerId: res.customerId,
                  conversionMode: 'partner_sale',
                  convertedAt: new Date().toISOString(),
                };
                lastSavedProformaRef.current = updatedPf;
                setLastSavedProforma(updatedPf);
              }
            }
            addToast(
              `Converted ${res.proformaNo} to live Sale (${formatINR(res.grandTotal)} · ${res.skuCount} SKUs)`,
              'success',
            );
            return res;
          }}
          onOpenPartyLedger={(customerId) => navigate(`/ledger/${customerId}`)}
        />
      )}

      {isAcquisition && onboardTarget && (
        <LeadToPartnerOnboardingModal
          isOpen={Boolean(onboardTarget)}
          lead={onboardTarget.lead}
          initialProforma={onboardTarget.proforma}
          availableProformas={workspaceProformas.filter((p) => p.leadId === onboardTarget.lead.id)}
          onClose={() => setOnboardTarget(null)}
          onConfirm={async (payload) => {
            const res = await onboardLeadAndConvertProforma(payload);
            if (payload.proformaId && editingId === payload.proformaId) {
              setStatus('Converted');
              if (lastSavedProformaRef.current) {
                const updatedPf: LeadProforma = {
                  ...lastSavedProformaRef.current,
                  status: 'Converted',
                  margBillNo: payload.margBillNo?.trim() || lastSavedProformaRef.current.margBillNo || null,
                  convertedSaleId: res.saleId,
                  convertedInvoiceId: res.invoiceId,
                  convertedCustomerId: res.customerId,
                  conversionMode: 'lead_onboarding',
                  convertedAt: new Date().toISOString(),
                };
                lastSavedProformaRef.current = updatedPf;
                setLastSavedProforma(updatedPf);
              }
            }
            addToast(
              `Onboarded ${payload.firmName} to Partner CRM${res.proformaNo ? ` & booked ${res.proformaNo}` : ''}`,
              'success',
            );
            return res;
          }}
          onOpenNewPartnerInCrm={(customerId) => {
            selectWorkspace('partner_crm');
            navigate(`/ledger/${customerId}`);
          }}
        />
      )}
    </>
  );

  if (viewMode === 'register') {
    return (
      <>
        <ProformaRegisterView
          workspaceMode={workspaceMode}
          proformas={mergedRegisterProformas}
          totalServerCount={registerTotalServerCount}
          isLoading={registerLoading}
          datePreset={datePreset}
          customFrom={customFrom}
          customTo={customTo}
          onDatePresetChange={(preset) => setDatePreset(preset)}
          onCustomDatesChange={(from, to) => {
            setCustomFrom(from);
            setCustomTo(to);
            setDatePreset('custom');
          }}
          onOpenNewProformaGate={() => openSelectionGate('new')}
          onOpenAlterationHub={(pf) => setAlterationProforma(pf)}
        />
        {sharedModals}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3 pb-28">
      {/* Executive Workspace Masthead (Pine-Emerald for Acquisition vs Midnight Sapphire for Partner CRM) */}
      <div
        className={`rounded-2xl border px-4 py-3.5 text-white shadow-lg ${
          isAcquisition
            ? 'border-[#1D6B62] bg-gradient-to-r from-[#0A2E2E] via-[#0F3A3C] to-[#134E4A]'
            : 'border-[#264785] bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBackToRegister}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-2.5 text-xs font-bold text-white hover:bg-white/20 transition-colors cursor-pointer"
              title={isAcquisition ? 'Back to Lead Quote Register (Esc)' : 'Back to Proforma Register (Esc)'}
            >
              <ArrowLeft className="size-4" />
              <span className="hidden sm:inline">Register</span>
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight flex items-center gap-2">
                  <FileSpreadsheet
                    className={`size-4 shrink-0 ${isAcquisition ? 'text-emerald-300' : 'text-sky-300'}`}
                  />
                  {isAcquisition ? 'Lead Proforma Sheet' : 'Proforma Invoice Sheet'}
                </h1>
                <span
                  className={`rounded-md bg-white/15 border border-white/20 px-2 py-0.5 text-[11px] font-mono font-bold tabular-nums ${
                    isAcquisition ? 'text-emerald-100' : 'text-sky-100'
                  }`}
                >
                  {proformaNumber}
                </span>
                {editingId && (
                  <span className="rounded-md bg-sky-500/25 border border-sky-300/40 px-2 py-0.5 text-[10.5px] font-bold text-sky-100">
                    Rev {editingRevisionNo}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                {isAcquisition
                  ? 'LPI quote builder · Catalog Rate & MRP only · Alt+L Lead Quote History'
                  : 'Marg-style rapid entry · Client rate memory · Alt+L Deal History (Rate & MRP only)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Proforma Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProformaStatus)}
              className={`h-8 rounded-lg border px-2.5 text-xs font-bold cursor-pointer focus:outline-none ${STATUS_BADGE_MAP[status]}`}
            >
              <option value="Draft">Draft</option>
              <option value="Pending Approval">Pending Approval</option>
              <option value="Sent">Sent</option>
              <option value="Accepted">Accepted</option>
              <option value="Approved">Approved</option>
              <option value="Shared">Shared</option>
              <option value="Converted">Converted</option>
              <option value="Expired">Expired</option>
              <option value="Cancelled">Cancelled</option>
            </select>

            {isPartnerCrm && isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowAdminCostCols((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-all cursor-pointer ${
                  showAdminCostCols
                    ? 'border-amber-300 bg-amber-400 text-slate-950 shadow-sm'
                    : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                }`}
                title="Super Admin only — hidden by default for screen-share safety"
              >
                {showAdminCostCols ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                <span>{showAdminCostCols ? 'Cost & Margin ON' : 'Cost & Margin Hidden'}</span>
              </button>
            )}

            {isAcquisition && selectedLead && (
              <>
                <button
                  type="button"
                  onClick={() => navigate(`/leads/call-mode?leadId=${selectedLead.id}`)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 px-2.5 text-xs font-semibold text-white cursor-pointer"
                  title="Return to Acquisition Call Mode"
                >
                  <PhoneCall className="size-3.5" />
                  Call Mode
                </button>
                <button
                  type="button"
                  onClick={() => setRateApprovalModalOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300/50 bg-amber-400/20 hover:bg-amber-400/30 px-2.5 text-xs font-semibold text-amber-100 cursor-pointer"
                  title="Request rate/scheme approval"
                >
                  <Percent className="size-3.5" />
                  Rate Approval
                </button>
              </>
            )}

            {isPartnerCrm && selectedCustomer && (
              <button
                type="button"
                onClick={() => navigate('/call-mode')}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 px-2.5 text-xs font-semibold text-white cursor-pointer"
                title="Return to Partner Call Mode"
              >
                <PhoneCall className="size-3.5" />
                Call Mode
              </button>
            )}

            <button
              type="button"
              onClick={() => openSelectionGate('new')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 px-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="size-3.5" />
              {isAcquisition ? 'New LPI' : 'New PI'}
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white text-slate-900 hover:bg-slate-100 px-3 text-xs font-bold shadow-xs cursor-pointer"
            >
              <History className={`size-3.5 ${isAcquisition ? 'text-emerald-700' : 'text-blue-700'}`} />
              History ({activeEntityProformas.length > 0 ? activeEntityProformas.length : workspaceProformas.length})
            </button>

            <button
              type="button"
              onClick={() => setCheatSheetOpen(true)}
              title="All Keyboard Shortcuts (F1 / ?)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <HelpCircle className="size-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Restore Draft Banner */}
      {savedDraftBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-4 py-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2 font-medium">
            <RotateCcw className="size-4 text-amber-600 shrink-0" />
            <span>
              Unsaved draft found from <strong>{formatShortDateIN(savedDraftBanner.savedAt)}</strong> with{' '}
              <strong>{savedDraftBanner.items.length}</strong> product row(s).
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setProformaNumber(savedDraftBanner.proformaNumber);
                setStatus(savedDraftBanner.status);
                setTaxType(savedDraftBanner.taxType);
                setValidityDays(savedDraftBanner.validityDays);
                setPaymentTerms(savedDraftBanner.paymentTerms);
                setNotes(savedDraftBanner.notes);
                setFreightAmount(savedDraftBanner.freightAmount);
                setFreightGstPct(savedDraftBanner.freightGstPct);
                setFreightNote(savedDraftBanner.freightNote);
                setBillDiscount(savedDraftBanner.billDiscount || { mode: 'pct', value: 0 });
                setItems(savedDraftBanner.items.map(recalcPartnerRow));
                setSavedDraftBanner(null);
                addToast('Draft restored.', 'success');
              }}
              className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1 text-xs font-bold text-white cursor-pointer"
            >
              Restore Draft
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeEntityId) {
                  try {
                    localStorage.removeItem(
                      `${DRAFT_STORAGE_PREFIX}:${workspaceMode}:${user?.id || 'anon'}:${activeEntityId}`,
                    );
                  } catch {
                    // ignore
                  }
                }
                setSavedDraftBanner(null);
              }}
              className="rounded-lg border border-amber-400 px-2.5 py-1 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Locked Party / Lead Header Banner, Compliance & Tax Strip */}
      <div className="rounded-2xl border border-border bg-card shadow-sm">
        <div className="grid grid-cols-1 gap-3 p-3.5 lg:grid-cols-12 lg:items-center">
          {/* Locked Party / Lead Strip */}
          <div className="lg:col-span-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 px-3.5 py-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2">
                <Building2
                  className={`size-4 shrink-0 ${isAcquisition ? 'text-emerald-600' : 'text-blue-600'}`}
                />
                <span className="truncate text-sm font-extrabold text-foreground">
                  {billToFirm
                    ? isAcquisition
                      ? billToFirm
                      : formatPartnerDisplayName(billToFirm)
                    : isAcquisition
                      ? selectedLead
                        ? selectedLead.firmName || selectedLead.contactPerson
                        : 'No Lead Selected'
                      : selectedCustomer
                        ? formatPartnerDisplayName(selectedCustomer.firmName || selectedCustomer.name)
                        : 'No Party Selected'}
                </span>
                {isAcquisition && selectedLead?.leadCode && (
                  <span className="rounded bg-emerald-100 dark:bg-emerald-950/60 px-1.5 py-0 font-mono text-[9.5px] font-bold text-emerald-800 dark:text-emerald-200">
                    {selectedLead.leadCode}
                  </span>
                )}
                {unlistedProspect && (isAcquisition ? !selectedLead : !selectedCustomer) && (
                  <span className="rounded bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0 text-[9.5px] font-bold text-amber-800 dark:text-amber-200">
                    Prospect
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
                  <MapPin className="size-3 text-slate-400 shrink-0" />
                  {lockedPartyTerritory}
                </span>
                {isAcquisition && selectedLead && (
                  <span className="rounded bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-1.5 py-0 text-[10px] font-semibold text-teal-800 dark:text-teal-200">
                    {selectedLead.stage}
                  </span>
                )}
                {isAcquisition && selectedLead && (
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                    DL: {selectedLead.licenseReadiness}
                  </span>
                )}
                {clientRateMemory.size > 0 && (
                  <span
                    className={`rounded border px-1.5 py-0 text-[10px] font-semibold ${
                      isAcquisition
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                        : 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                    }`}
                  >
                    {isAcquisition ? 'Prior LPI rate loaded' : 'Rate memory active'}
                  </span>
                )}
                {!billToGstin && (
                  <span className="rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                    GSTIN missing
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => openSelectionGate('change_party')}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border bg-white dark:bg-slate-800 px-2.5 text-[11px] font-bold cursor-pointer ${
                isAcquisition
                  ? 'border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-700 dark:text-blue-300'
              }`}
            >
              <RefreshCw className="size-3" />
              {isAcquisition ? 'Change Lead' : 'Change Party'}
            </button>
          </div>

          {/* PI Number */}
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              Proforma No.
            </label>
            <input
              type="text"
              value={proformaNumber}
              onChange={(e) => {
                proformaNoManuallyEditedRef.current = true;
                setProformaNumber(e.target.value);
              }}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 font-mono text-xs font-bold text-foreground focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {/* Tax Regime */}
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              Tax Regime (Auto)
            </label>
            <select
              value={taxType}
              onChange={(e) => setTaxType(e.target.value as 'CGST_SGST' | 'IGST')}
              className="h-10 w-full rounded-xl border border-border bg-background px-2.5 text-xs font-semibold text-foreground focus:border-blue-500 focus:outline-none cursor-pointer"
            >
              <option value="IGST">Inter-State · IGST</option>
              <option value="CGST_SGST">Intra-State · CGST + SGST</option>
            </select>
          </div>

          {/* Validity */}
          <div className="lg:col-span-1">
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              Valid (d)
            </label>
            <input
              type="number"
              min={1}
              max={90}
              value={validityDays}
              onChange={(e) => setValidityDays(Math.max(1, Number(e.target.value) || 7))}
              className="h-10 w-full rounded-xl border border-border bg-background px-2.5 text-center font-mono text-xs font-bold tabular-nums focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Compliance + Billing Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-2 lg:justify-end">
            {compliance && (
              <div
                title={compliance.ok ? 'DL 20B & DL 21B verified' : compliance.issues.join(' · ')}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold ${
                  compliance.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                }`}
              >
                {compliance.ok ? <CheckCircle2 className="size-3.5 shrink-0" /> : <AlertTriangle className="size-3.5 shrink-0" />}
                <span className="truncate max-w-[110px]">
                  {compliance.ok ? 'DL Verified' : compliance.issues[0]}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowBillingDetails((v) => !v)}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-muted/50 hover:bg-muted px-2.5 text-xs font-semibold text-foreground cursor-pointer"
            >
              <span>Bill-To Details</span>
              {showBillingDetails ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </button>
          </div>
        </div>

        {/* Smart Preferred Transport & Different Delivery Address Alert (GST Bill-To stays DL!) */}
        {isPartnerCrm &&
          selectedCustomer &&
          partnerMeta &&
          (partnerMeta.deliveryDiffFromDl ||
            partnerMeta.preferredTransport ||
            partnerMeta.transportRemark) && (
            <div
              className={`mx-3.5 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px] ${
                partnerMeta.deliveryDiffFromDl
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/35 text-amber-950 dark:text-amber-100'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/75 dark:bg-slate-800/45 text-foreground'
              }`}
            >
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 font-bold shrink-0">
                  {partnerMeta.deliveryDiffFromDl ? (
                    <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  ) : (
                    <Truck className="size-3.5 text-slate-500 shrink-0" />
                  )}
                  {partnerMeta.preferredTransport || 'Transport Dispatch'}
                </span>
                {partnerMeta.transportRemark && (
                  <span className="text-muted-foreground truncate max-w-[380px]" title={partnerMeta.transportRemark}>
                    {partnerMeta.transportRemark.replace(/\n+/g, ' / ')}
                  </span>
                )}
                {partnerMeta.deliveryDiffFromDl && (
                  <span className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-amber-400/70 bg-white/80 dark:bg-slate-900/70 px-2 py-0.5 font-semibold text-amber-900 dark:text-amber-200">
                    <span>
                      Ship To ≠ DL: {partnerMeta.deliveryAddress || 'See remark'}
                    </span>
                    {partnerMeta.deliveryPincode && (
                      <span className="font-mono font-bold tabular-nums">
                        PIN {partnerMeta.deliveryPincode}
                      </span>
                    )}
                    {partnerMeta.pincode &&
                      partnerMeta.deliveryPincode &&
                      partnerMeta.pincode !== partnerMeta.deliveryPincode && (
                        <span className="font-mono text-[10px] opacity-80 tabular-nums">
                          (DL {partnerMeta.pincode})
                        </span>
                      )}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const text = formatDispatchCopyText({
                      firmName: selectedCustomer.firmName || selectedCustomer.name,
                      dlPincode: partnerMeta.pincode,
                      preferredTransport: partnerMeta.preferredTransport,
                      transportRemark: partnerMeta.transportRemark,
                      deliveryDiffFromDl: partnerMeta.deliveryDiffFromDl,
                      deliveryAddress: partnerMeta.deliveryAddress,
                      deliveryPincode: partnerMeta.deliveryPincode,
                    });
                    try {
                      await navigator.clipboard.writeText(text);
                      addToast('Dispatch & Ship-To block copied!', 'success');
                    } catch {
                      addToast('Failed to copy dispatch details', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[10.5px] font-semibold hover:bg-muted cursor-pointer"
                >
                  <Copy className="size-3" />
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const line = formatDispatchCopyText({
                      firmName: selectedCustomer.firmName || selectedCustomer.name,
                      dlPincode: partnerMeta.pincode,
                      preferredTransport: partnerMeta.preferredTransport,
                      transportRemark: partnerMeta.transportRemark,
                      deliveryDiffFromDl: partnerMeta.deliveryDiffFromDl,
                      deliveryAddress: partnerMeta.deliveryAddress,
                      deliveryPincode: partnerMeta.deliveryPincode,
                    })
                      .split('\n')
                      .slice(1)
                      .join(' | ');
                    if (!line) return;
                    setNotes((prev) => (prev.includes(line) ? prev : `${prev.trim()}\n${line}`.trim()));
                    addToast('Appended transport & Ship-To note to Dispatch Notes.', 'success');
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-400/80 bg-amber-100/90 dark:bg-amber-900/50 px-2 py-1 text-[10.5px] font-bold text-amber-900 dark:text-amber-100 hover:bg-amber-200/80 cursor-pointer"
                >
                  + Add to Dispatch Notes
                </button>
              </div>
            </div>
          )}

        {/* Expandable Billing Details */}
        {showBillingDetails && (
          <div className="grid grid-cols-1 gap-2.5 border-t border-border bg-muted/25 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              placeholder="Firm Name"
              value={billToFirm}
              onChange={(e) => setBillToFirm(e.target.value)}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs"
            />
            <input
              type="text"
              placeholder="Contact Person"
              value={billToContact}
              onChange={(e) => setBillToContact(e.target.value)}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs"
            />
            <input
              type="text"
              placeholder="Phone"
              value={billToPhone}
              onChange={(e) => setBillToPhone(e.target.value)}
              className="h-9 rounded-lg border border-border bg-background px-2.5 font-mono text-xs"
            />
            <input
              type="text"
              placeholder="GSTIN"
              value={billToGstin}
              onChange={(e) => {
                const v = e.target.value.toUpperCase();
                setBillToGstin(v);
                setTaxType(detectTaxTypeForSupply(company, billToState, v));
              }}
              className="h-9 rounded-lg border border-border bg-background px-2.5 font-mono text-xs uppercase"
            />
            <input
              type="text"
              placeholder="Address"
              value={billToAddress}
              onChange={(e) => setBillToAddress(e.target.value)}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs sm:col-span-2"
            />
            <input
              type="text"
              placeholder="State"
              value={billToState}
              onChange={(e) => {
                const v = e.target.value;
                setBillToState(v);
                setTaxType(detectTaxTypeForSupply(company, v, billToGstin));
              }}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs"
            />
            <input
              type="text"
              placeholder="DL 20B / 21B"
              value={[billToDl20b, billToDl21b].filter(Boolean).join(' / ')}
              onChange={(e) => {
                const parts = e.target.value.split('/');
                setBillToDl20b((parts[0] || '').trim());
                setBillToDl21b((parts[1] || '').trim());
              }}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs"
            />
          </div>
        )}
      </div>

      {/* Clean Single-Row Marg Keyboard Ribbon + Optional Super-Admin Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <div className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-border bg-card px-2.5 py-1 font-medium text-foreground shadow-2xs">
            <span className="inline-flex items-center gap-1">
              <Keyboard className="size-3 text-blue-600 shrink-0" />
              <kbd className="font-mono font-bold">Enter</kbd> Next
            </span>
            <span className="text-muted-foreground/50">·</span>
            <span><kbd className="font-mono font-bold">F2</kbd> / Type Item List</span>
            <span className="text-muted-foreground/50">·</span>
            <span><kbd className="font-mono font-bold">End</kbd> Blank / Freight</span>
            <span className="text-muted-foreground/50">·</span>
            <span><kbd className="font-mono font-bold">↑↓+Enter</kbd> Edit Row</span>
            <span className="text-muted-foreground/50">·</span>
            <span><kbd className="font-mono font-bold">Esc</kbd> Remove</span>
            <span className="text-muted-foreground/50 hidden md:inline">·</span>
            <span className="hidden md:inline"><kbd className="font-mono font-bold">F3</kbd> Scheme</span>
            <span className="text-muted-foreground/50 hidden md:inline">·</span>
            <span className="hidden md:inline"><kbd className="font-mono font-bold">F5</kbd> Net Rate</span>
            <span className="text-muted-foreground/50 hidden lg:inline">·</span>
            <span className="hidden lg:inline"><kbd className="font-mono font-bold">F4</kbd> Cash Disc</span>
            <span className="text-muted-foreground/50 hidden xl:inline">·</span>
            <span className="hidden xl:inline"><kbd className="font-mono font-bold">Alt+L</kbd> History</span>
            <span className="text-muted-foreground/50 hidden xl:inline">·</span>
            <span className="hidden xl:inline"><kbd className="font-mono font-bold">Alt+C</kbd> Copy {isAcquisition ? 'LPI' : 'PI'}</span>
            <span className="text-muted-foreground/50">·</span>
            <span><kbd className="font-mono font-bold">Ctrl+S</kbd> Save</span>
          </div>

          <button
            type="button"
            onClick={() => setCheatSheetOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card hover:bg-muted px-2 py-1 text-[10.5px] font-bold text-foreground cursor-pointer"
          >
            <kbd className="font-mono">F1</kbd> All Keys
          </button>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-[10.5px] font-medium text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoOpenNextItem}
              onChange={(e) => setAutoOpenNextItem(e.target.checked)}
              className="size-3 accent-blue-600"
            />
            Auto-open Item Master
          </label>
        </div>

        {showMargins && (
          <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-semibold">
            <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300">
              <span className="inline-block size-2.5 rounded-sm bg-rose-500" /> Loss (&lt; Cost)
            </span>
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
              <span className="inline-block size-2.5 rounded-sm bg-amber-400" /> Low Margin (&lt;25%)
            </span>
          </div>
        )}
      </div>

      {/* Marg-Style Smart Product Entry Spreadsheet */}
      <div className="rounded-2xl border border-border bg-card shadow-sm overflow-visible">
        <div className="overflow-x-auto overflow-y-visible rounded-2xl">
          <table className="w-full min-w-[980px] border-collapse text-left text-xs">
            <thead>
              <tr className="bg-[#EBF2FC] text-[#1E3A5F] border-b border-[#C7D9F2] text-[10.5px] font-extrabold uppercase tracking-wider dark:bg-slate-800/95 dark:text-slate-200 dark:border-slate-700">
                <th className="w-9 px-2 py-2.5 text-center">#</th>
                <th className="min-w-[270px] px-2.5 py-2.5">Product &amp; Salt Composition</th>
                <th className="w-24 px-2 py-2.5">HSN / Pack</th>
                <th className="w-20 px-2 py-2.5 text-right">Qty *</th>
                <th className="w-16 px-2 py-2.5 text-right">Free</th>
                <th className="w-20 px-2 py-2.5 text-right">MRP (₹)</th>
                <th className="w-32 px-2 py-2.5 text-right">Rate (₹)</th>
                <th className="w-16 px-2 py-2.5 text-right">Disc %</th>
                <th className="w-16 px-2 py-2.5 text-right">GST %</th>
                <th className="w-24 px-2 py-2.5 text-right">Taxable</th>
                <th className="w-24 px-2 py-2.5 text-right">Total</th>
                {showMargins && (
                  <th className="w-28 px-2 py-2.5 text-right bg-amber-100/80 text-amber-950 dark:bg-amber-950/60 dark:text-amber-200">
                    Cost / Margin
                  </th>
                )}
                <th className="w-9 px-1.5 py-2.5 text-center"></th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border">
              {items.map((row, idx) => {
                const ev = rowEvaluations.get(row.rowId);
                const isLoss = showMargins && ev?.status === 'loss';
                const isLowMargin = showMargins && ev?.status === 'low_margin';
                const isDuplicate = riskCounts.duplicateKeys.has(
                  row.productId || normProductKey(row.brandName),
                );
                const isAboveMrp = Boolean(row.mrp && row.mrp > 0 && row.appliedRate > row.mrp + 0.01);
                const rateDiffersFromList =
                  row.rateListPrice > 0 && Math.abs(row.appliedRate - row.rateListPrice) > 0.01;

                const isRowCursorHighlighted = highlightedRowIndex === idx;
                const rowBg = isRowCursorHighlighted
                  ? isAcquisition
                    ? 'bg-emerald-50/95 dark:bg-emerald-950/45 border-l-4 border-l-[#0A2E2E] dark:border-l-emerald-400 ring-1 ring-inset ring-emerald-400/50'
                    : 'bg-blue-50/95 dark:bg-blue-950/45 border-l-4 border-l-[#0F1E3D] dark:border-l-sky-400 ring-1 ring-inset ring-blue-400/50'
                  : isLoss
                    ? 'bg-rose-50/95 hover:bg-rose-100/75 dark:bg-rose-950/40 dark:hover:bg-rose-950/55 border-l-4 border-l-rose-600'
                    : isLowMargin
                      ? 'bg-amber-50/95 hover:bg-amber-100/70 dark:bg-amber-950/35 dark:hover:bg-amber-950/50 border-l-4 border-l-amber-500'
                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 border-l-4 border-l-transparent';

                return (
                  <tr
                    key={row.rowId}
                    ref={(el) => {
                      rowRefs.current[row.rowId] = el;
                    }}
                    className={`transition-colors ${rowBg}`}
                  >
                    <td className="px-2 py-2 text-center font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                      {idx + 1}
                    </td>

                    <td className="px-2.5 py-2 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-foreground">{row.brandName}</span>
                        {row.schemeLabel && row.schemeLabel !== 'Net' && row.schemeLabel !== 'Net Rate' && row.schemeLabel !== '0' && (
                          <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">
                            {row.schemeLabel}
                          </span>
                        )}
                        {row.stockStatus === 'Out of Stock' && (
                          <span className="rounded bg-rose-100 dark:bg-rose-900/50 px-1.5 py-0 text-[9.5px] font-bold text-rose-700 dark:text-rose-200">
                            Out of stock
                          </span>
                        )}
                        {row.stockStatus === 'Low Stock' && (
                          <span className="rounded bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0 text-[9.5px] font-bold text-amber-800 dark:text-amber-200">
                            Low stock{row.stockQty != null ? ` (${row.stockQty})` : ''}
                          </span>
                        )}
                        {isDuplicate && (
                          <span className="rounded bg-purple-100 dark:bg-purple-900/50 px-1.5 py-0 text-[9.5px] font-bold text-purple-700 dark:text-purple-200">
                            Duplicate
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-muted-foreground line-clamp-1" title={row.composition}>
                        {row.composition}
                      </div>

                      {/* Smart Guardrail & Rate Memory Badges (100% Trade-Secret Masked unless showMargins === true) */}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {row.rateSource === 'last_invoice' && (
                          <span className="inline-flex items-center gap-1 rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0 text-[9.5px] font-semibold text-blue-700 dark:text-blue-300">
                            Last billed{row.rateSourceDate ? ` · ${formatShortDateIN(row.rateSourceDate)}` : ''}
                          </span>
                        )}
                        {row.rateSource === 'last_proforma' && (
                          <span className="inline-flex items-center gap-1 rounded border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0 text-[9.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                            Last PI rate{row.rateSourceDate ? ` · ${formatShortDateIN(row.rateSourceDate)}` : ''}
                          </span>
                        )}
                        {showMargins && ev?.costIncreased && (
                          <span className="inline-flex items-center gap-1 rounded border border-orange-300 dark:border-orange-700 bg-orange-100 dark:bg-orange-950/60 px-1.5 py-0 text-[9.5px] font-bold text-orange-800 dark:text-orange-200">
                            <TrendingUp className="size-2.5" />
                            {ev.previousCost != null && ev.currentCost != null
                              ? `Cost ↑ ${formatINR(ev.previousCost)} → ${formatINR(ev.currentCost)}${ev.costChangePct != null ? ` (+${ev.costChangePct.toFixed(1)}%)` : ''}`
                              : 'Cost Revised — Verify Rate'}
                          </span>
                        )}
                        {isLoss && (
                          <span className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-600 px-1.5 py-0 text-[9.5px] font-bold text-white">
                            <ShieldAlert className="size-2.5" />
                            {ev?.marginPct != null ? `Loss (${ev.marginPct.toFixed(1)}%)` : 'Loss Risk — Below Floor'}
                          </span>
                        )}
                        {!isLoss && isLowMargin && (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-400 bg-amber-400/90 px-1.5 py-0 text-[9.5px] font-bold text-amber-950">
                            <AlertTriangle className="size-2.5" />
                            {ev?.marginPct != null ? `Low Margin (${ev.marginPct.toFixed(1)}%)` : 'Low Margin (<25%)'}
                          </span>
                        )}
                        {isAboveMrp && (
                          <span className="rounded bg-rose-100 border border-rose-300 px-1.5 py-0 text-[9.5px] font-bold text-rose-800">
                            Rate &gt; MRP!
                          </span>
                        )}
                        {rateDiffersFromList && (
                          <button
                            type="button"
                            onClick={() => updateRow(row.rowId, { appliedRate: row.rateListPrice, rateSource: 'rate_list' })}
                            className="text-[9.5px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                            title="Reset to Rate List price"
                          >
                            List: {formatINR(row.rateListPrice)} ↺
                          </button>
                        )}
                      </div>
                    </td>

                    <td className="px-2 py-2 align-top text-[10.5px]">
                      <div className="font-mono text-muted-foreground">{row.hsnCode}</div>
                      <div className="text-foreground/80 truncate max-w-[92px]">{row.packing}</div>
                    </td>

                    {/* Qty — starts BLANK, never defaults to 1 */}
                    <td className="px-1.5 py-2 align-top">
                      <input
                        ref={(el) => {
                          qtyRefs.current[row.rowId] = el;
                        }}
                        type="number"
                        min={1}
                        step={1}
                        placeholder="Qty"
                        value={row.qtyInput === null ? '' : String(row.qtyInput)}
                        onFocus={() => {
                          setFocusedRowId(row.rowId);
                          setHighlightedRowIndex(null);
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            updateRow(row.rowId, { qtyInput: null });
                          } else {
                            const n = Math.max(0, Math.round(Number(raw) || 0));
                            updateRow(row.rowId, { qtyInput: n > 0 ? n : null });
                          }
                        }}
                        onBlur={() => applyQtySchemeFree(row)}
                        onKeyDown={(e) => handleRowCellKeyDown(row, idx, 'qty', e)}
                        className={`h-8 w-full rounded-lg border px-2 text-right font-mono text-xs font-bold tabular-nums focus:outline-none focus:ring-2 ${
                          row.qtyInput === null
                            ? 'border-blue-300 bg-blue-50/50 placeholder:text-blue-400 dark:bg-blue-950/20 focus:ring-blue-500/30'
                            : 'border-border bg-background focus:border-blue-500 focus:ring-blue-500/20'
                        }`}
                      />
                    </td>

                    {/* Free Qty */}
                    <td className="px-1.5 py-2 align-top">
                      <input
                        ref={(el) => {
                          freeRefs.current[row.rowId] = el;
                        }}
                        type="number"
                        min={0}
                        step={1}
                        value={row.freeQty === 0 ? '' : String(row.freeQty)}
                        placeholder="0"
                        onFocus={() => {
                          setFocusedRowId(row.rowId);
                          setHighlightedRowIndex(null);
                        }}
                        onChange={(e) => {
                          setManualFreeRows((prev) => new Set(prev).add(row.rowId));
                          const n = Math.max(0, Math.round(Number(e.target.value) || 0));
                          updateRow(row.rowId, { freeQty: n });
                        }}
                        onKeyDown={(e) => handleRowCellKeyDown(row, idx, 'free', e)}
                        className="h-8 w-full rounded-lg border border-border bg-background px-1.5 text-right font-mono text-xs tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                    </td>

                    {/* MRP (auto-populated from Products / Marg Batches; editable if unset) */}
                    <td className="px-1.5 py-2 align-top">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.mrp && row.mrp > 0 ? String(row.mrp) : ''}
                        placeholder="—"
                        onChange={(e) => {
                          const raw = e.target.value;
                          const v = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                          updateRow(row.rowId, { mrp: v });
                        }}
                        title="Auto-loaded from Products / Marg Sync (editable if missing)"
                        className="h-8 w-full rounded-lg border border-transparent hover:border-border focus:border-blue-500 bg-transparent focus:bg-background px-1.5 text-right font-mono text-[11.5px] text-muted-foreground focus:text-foreground tabular-nums focus:outline-none"
                      />
                    </td>

                    {/* Editable Rate (₹) + Alt+L Last Deal History button */}
                    <td className="px-1.5 py-2 align-top">
                      <div className="flex items-center gap-1">
                        <input
                          ref={(el) => {
                            rateRefs.current[row.rowId] = el;
                          }}
                          type="number"
                          min={0}
                          step="0.01"
                          value={row.appliedRate === 0 ? '' : String(row.appliedRate)}
                          placeholder="0.00"
                          onFocus={() => {
                            setFocusedRowId(row.rowId);
                            setHighlightedRowIndex(null);
                          }}
                          onChange={(e) => {
                            const v = Math.max(0, Number(e.target.value) || 0);
                            updateRow(row.rowId, { appliedRate: v });
                          }}
                          onKeyDown={(e) => handleRowCellKeyDown(row, idx, 'rate', e)}
                          className={`h-8 w-full rounded-lg border px-2 text-right font-mono text-xs font-bold tabular-nums focus:outline-none focus:ring-2 ${
                            isLoss
                              ? 'border-rose-500 bg-white text-rose-700 focus:ring-rose-500/30 dark:bg-slate-900 dark:text-rose-300'
                              : isLowMargin
                                ? 'border-amber-500 bg-white text-amber-900 focus:ring-amber-500/30 dark:bg-slate-900 dark:text-amber-200'
                                : 'border-border bg-background focus:border-blue-500 focus:ring-blue-500/20'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setDealHistoryTargetRow(row)}
                          title="Last 3 historical rates for this SKU & Party (Alt+L)"
                          aria-label={`Last deal history for ${row.brandName}`}
                          className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 dark:hover:bg-blue-950/50 text-muted-foreground cursor-pointer"
                        >
                          <Clock className="size-3.5" />
                        </button>
                      </div>
                    </td>

                    {/* Disc % */}
                    <td className="px-1.5 py-2 align-top">
                      <input
                        ref={(el) => {
                          discRefs.current[row.rowId] = el;
                        }}
                        type="number"
                        min={0}
                        max={99}
                        step="0.5"
                        value={row.discountPct === 0 ? '' : String(row.discountPct)}
                        placeholder="0"
                        onFocus={() => {
                          setFocusedRowId(row.rowId);
                          setHighlightedRowIndex(null);
                        }}
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(99, Number(e.target.value) || 0));
                          updateRow(row.rowId, { discountPct: v });
                        }}
                        onKeyDown={(e) => handleRowCellKeyDown(row, idx, 'disc', e)}
                        className="h-8 w-full rounded-lg border border-border bg-background px-1.5 text-right font-mono text-xs tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                    </td>

                    {/* GST % */}
                    <td className="px-1.5 py-2 align-top">
                      <select
                        ref={(el) => {
                          gstRefs.current[row.rowId] = el;
                        }}
                        value={row.gstPct}
                        onFocus={() => {
                          setFocusedRowId(row.rowId);
                          setHighlightedRowIndex(null);
                        }}
                        onChange={(e) => updateRow(row.rowId, { gstPct: Number(e.target.value) || 0 })}
                        onKeyDown={(e) => handleRowCellKeyDown(row, idx, 'gst', e)}
                        className="h-8 w-full rounded-lg border border-border bg-background px-1 text-right font-mono text-[11px] tabular-nums focus:border-blue-500 focus:outline-none cursor-pointer"
                      >
                        <option value={0}>0%</option>
                        <option value={5}>5%</option>
                        <option value={12}>12%</option>
                        <option value={18}>18%</option>
                        <option value={28}>28%</option>
                      </select>
                    </td>

                    <td className="px-2 py-2.5 align-top text-right font-mono text-[11.5px] tabular-nums text-foreground">
                      {row.qtyInput ? formatINR(row.taxableAmount) : '—'}
                    </td>

                    <td className="px-2 py-2.5 align-top text-right font-mono text-xs font-extrabold tabular-nums text-foreground">
                      {row.qtyInput ? formatINR(row.lineTotal) : '—'}
                    </td>

                    {/* Super Admin Only Cost & Margin Column (strictly hidden by default and NEVER shown in acquisition) */}
                    {showMargins && (
                      <td className="px-2 py-2 align-top text-right font-mono text-[10.5px] tabular-nums bg-amber-50/50 dark:bg-amber-950/20">
                        {ev?.hasCostData && ev.currentCost != null ? (
                          <div>
                            <div className="font-bold text-slate-800 dark:text-slate-100">
                              Cost: {formatINR(ev.currentCost)}
                            </div>
                            <div
                              className={`font-extrabold ${
                                isLoss
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : isLowMargin
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {ev.marginPct != null ? `${ev.marginPct.toFixed(1)}%` : '—'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">No cost set</span>
                        )}
                      </td>
                    )}

                    <td className="px-1.5 py-2 align-top text-center">
                      <button
                        type="button"
                        onClick={() => removeRowWithUndo(row, idx)}
                        title="Remove line (Esc on Qty / Delete)"
                        className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {/* Always-present Marg-style Add Product Row */}
              <tr
                className={
                  highlightedRowIndex === null
                    ? 'bg-blue-50/40 dark:bg-slate-900/50'
                    : 'bg-slate-50/60 dark:bg-slate-900/30'
                }
              >
                <td className="px-2 py-2.5 text-center text-muted-foreground">
                  <Plus className="size-3.5 mx-auto" />
                </td>
                <td colSpan={showMargins ? 12 : 11} className="px-2.5 py-2">
                  <div ref={addContainerRef} className="relative flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[260px] max-w-xl">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-blue-600" />
                      <input
                        ref={addInputRef}
                        type="text"
                        value={addSearch}
                        onMouseDown={() => setHighlightedRowIndex(null)}
                        onChange={(e) => {
                          const val = e.target.value;
                          setHighlightedRowIndex(null);
                          setAddSearch(val);
                          setAddMenuOpen(val.trim().length > 0);
                        }}
                        onKeyDown={handleBlankRowKeyDown}
                        placeholder="Blank row · Type letters or Enter for Item Master · ↑↓ Inspect/Edit rows · End / Tab → Freight"
                        className="h-9 w-full rounded-xl border border-blue-300 dark:border-blue-800 bg-background pl-9 pr-3 text-xs font-medium text-foreground shadow-xs placeholder:text-muted-foreground focus:border-blue-600 focus:bg-blue-50/40 dark:focus:bg-blue-950/25 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />

                      {addMenuOpen &&
                        addDropdownStyle &&
                        typeof document !== 'undefined' &&
                        createPortal(
                          <div
                            ref={addDropdownRef}
                            style={addDropdownStyle}
                            className="rounded-xl border border-border bg-popover shadow-2xl overflow-hidden"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/60 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              <span>Matching Products ({filteredProducts.length})</span>
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setAddMenuOpen(false);
                                  setMargInitialQuery(addSearch.trim());
                                  setMargModalOpen(true);
                                }}
                                className="rounded bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-blue-700 cursor-pointer normal-case"
                              >
                                Open Product Master (F2) →
                              </button>
                            </div>
                            <div className="max-h-72 overflow-y-auto">
                              {filteredProducts.length === 0 ? (
                                <div className="px-4 py-5 text-center text-xs text-muted-foreground space-y-2">
                                  <div>No matching active products found for &ldquo;{addSearch.trim()}&rdquo;.</div>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setAddMenuOpen(false);
                                      setMargInitialQuery(addSearch.trim());
                                      setMargModalOpen(true);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                                  >
                                    Browse All in Product Master (F2)
                                  </button>
                                </div>
                              ) : (
                                filteredProducts.map((p, i) => {
                                  const prev = lookupClientPreviousRate(clientRateMemory, p.id, p.brandName);
                                  const listRate = resolveCatalogListRate(p);
                                  const costSig = lookupCostSignal(p.id, p.brandName);

                                  return (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onMouseEnter={() => setHighlightedIdx(i)}
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        addProductRow(p);
                                      }}
                                      className={`flex w-full items-center justify-between gap-3 border-b border-border/50 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                                        i === highlightedIdx
                                          ? 'bg-blue-50 dark:bg-blue-950/60'
                                          : 'hover:bg-muted/50'
                                      }`}
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-bold text-foreground">{p.brandName}</span>
                                          <span className="rounded bg-muted px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
                                            {p.packing}
                                          </span>
                                          {prev && (
                                            <span className="rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0 text-[9.5px] font-bold text-blue-700 dark:text-blue-300">
                                              Prev {formatINR(prev.rate)}
                                            </span>
                                          )}
                                          {showMargins && costSig?.costIncreased && (
                                            <span className="rounded bg-orange-100 dark:bg-orange-950/60 px-1.5 py-0 text-[9.5px] font-bold text-orange-800 dark:text-orange-200">
                                              Cost ↑
                                            </span>
                                          )}
                                        </div>
                                        <div className="truncate text-[10.5px] text-muted-foreground">{p.composition}</div>
                                      </div>
                                      <div className="shrink-0 text-right font-mono tabular-nums">
                                        <div className="font-bold text-foreground">
                                          Rate {listRate > 0 ? formatINR(listRate) : '—'}
                                        </div>
                                        <div className="text-[10px] text-muted-foreground">
                                          MRP {p.mrp > 0 ? formatINR(p.mrp) : '—'} · GST {p.gstPercentage || 5}%
                                        </div>
                                      </div>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                            <div className="flex items-center justify-between border-t border-border bg-muted/40 px-3 py-1 text-[10px] text-muted-foreground">
                              <span>↑↓ Navigate · Enter Add (→ Qty) · Esc Close</span>
                              <span>Rate &amp; MRP only</span>
                            </div>
                          </div>,
                          document.body,
                        )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        setMargInitialQuery(addSearch.trim());
                        setMargModalOpen(true);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/70 px-3 text-xs font-bold text-blue-700 dark:text-blue-300 cursor-pointer"
                    >
                      <Search className="size-3.5" />
                      Product Master (F2)
                    </button>

                    <button
                      type="button"
                      onClick={jumpToFreight}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-card hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 px-3 text-xs font-semibold text-muted-foreground cursor-pointer"
                    >
                      <Truck className="size-3.5" />
                      Done · Go to Freight
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Summary Grid: Freight + Terms + GST Slabs | Totals */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left: Freight (Marg End Target), GST Slabs & Notes */}
        <div className="flex flex-col gap-3 lg:col-span-7">
          <div
            ref={freightSectionRef}
            className={`rounded-2xl border bg-card p-3.5 shadow-sm transition-all ${
              freightHighlighted
                ? 'border-blue-500 ring-4 ring-blue-500/20'
                : 'border-border'
            }`}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-foreground">
                <Truck className="size-4 text-blue-600" />
                Freight &amp; Forwarding Charges
              </h3>
              <span className="text-[10.5px] font-medium text-muted-foreground">
                Press Enter to Save Proforma · Tab for GST % / Transporter
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[10px] font-bold uppercase text-muted-foreground">
                  Freight Amount (₹)
                </label>
                <input
                  ref={freightInputRef}
                  type="number"
                  min={0}
                  step="1"
                  value={freightAmount === 0 ? '' : String(freightAmount)}
                  placeholder="0.00"
                  onChange={(e) => setFreightAmount(Math.max(0, Number(e.target.value) || 0))}
                  onKeyDown={(e) => handleFreightKeyDown('amount', e)}
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 text-right font-mono text-sm font-bold tabular-nums focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[10px] font-bold uppercase text-muted-foreground">
                  Freight GST %
                </label>
                <select
                  ref={freightGstRef}
                  value={freightGstPct}
                  onChange={(e) => setFreightGstPct(Number(e.target.value) || 0)}
                  onKeyDown={(e) => handleFreightKeyDown('gst', e)}
                  className="h-9 w-full rounded-lg border border-border bg-background px-2 font-mono text-xs font-semibold focus:border-blue-500 focus:outline-none cursor-pointer"
                >
                  <option value={0}>0% (Exempt / To-Pay)</option>
                  <option value={5}>5% GST</option>
                  <option value={12}>12% GST</option>
                  <option value={18}>18% GST</option>
                </select>
              </div>
              <div className="sm:col-span-5">
                <label className="mb-1 block text-[10px] font-bold uppercase text-muted-foreground">
                  Transporter / Note
                </label>
                <input
                  ref={freightNoteRef}
                  type="text"
                  value={freightNote}
                  onChange={(e) => setFreightNote(e.target.value)}
                  onKeyDown={(e) => handleFreightKeyDown('note', e)}
                  placeholder="e.g., VRL / TCI Cargo Door Delivery"
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-3.5 shadow-sm">
              <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                Payment Terms
              </label>
              <input
                type="text"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs focus:border-blue-500 focus:outline-none"
              />
              <label className="mb-1 mt-2.5 block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                Notes &amp; Dispatch Instructions
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none resize-none"
              />
            </div>

            <div className="rounded-2xl border border-border bg-card p-3.5 shadow-sm">
              <h4 className="mb-2 text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                GST Slab Summary
              </h4>
              {totals.gstSlabs.length === 0 ? (
                <div className="py-5 text-center text-xs text-muted-foreground">
                  Add products &amp; quantities to view tax split.
                </div>
              ) : (
                <table className="w-full text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-border text-left text-[10px] uppercase text-muted-foreground">
                      <th className="py-1">Slab</th>
                      <th className="py-1 text-right">Taxable</th>
                      <th className="py-1 text-right">{taxType === 'CGST_SGST' ? 'C+S GST' : 'IGST'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {totals.gstSlabs.map((s) => (
                      <tr key={s.gstPct}>
                        <td className="py-1.5 font-semibold">{s.gstPct}%</td>
                        <td className="py-1.5 text-right font-mono">{formatINR(s.taxableAmount)}</td>
                        <td className="py-1.5 text-right font-mono font-bold">{formatINR(s.totalTax)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="mt-2.5 rounded-lg border border-blue-200/80 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 px-2.5 py-1.5 text-[10.5px] font-semibold text-blue-900 dark:text-blue-200">
                {numberToIndianWords(totals.grandTotal)}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Commercial Totals Card */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="border-b border-border bg-muted/40 px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
                Proforma Summary
              </h3>
              <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                {totals.billedLineCount}/{totals.lineCount} billed · {totals.totalQty} qty{totals.totalFreeQty > 0 ? ` (+${totals.totalFreeQty} free)` : ''}
              </span>
            </div>
            <div className="space-y-2 p-4 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Gross Subtotal</span>
                <span className="font-mono font-semibold tabular-nums">{formatINR(totals.subtotalAmount)}</span>
              </div>
              {totals.discountTotal > 0 && (
                <div className="flex justify-between text-amber-700 dark:text-amber-300">
                  <span>
                    Trade Discount
                    {totals.cashDiscountAmount > 0 ? ' + Cash Disc' : ''}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">− {formatINR(totals.discountTotal)}</span>
                </div>
              )}
              {totals.cashDiscountAmount > 0 && (
                <div className="flex justify-between items-center text-[11px] text-amber-700 dark:text-amber-300 pl-2">
                  <span>
                    ↳ Cash Discount ({billDiscount.mode === 'pct' ? `${billDiscount.value}%` : formatINR(billDiscount.value)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setBillDiscountOpen(true)}
                    className="font-mono font-semibold hover:underline cursor-pointer"
                  >
                    − {formatINR(totals.cashDiscountAmount)} (F4)
                  </button>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Taxable Goods Value</span>
                <span className="font-mono font-semibold tabular-nums">{formatINR(totals.taxableAmount)}</span>
              </div>
              {totals.freeGoodsValue > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
                  <span>Free-Goods Scheme Value (Info)</span>
                  <span className="font-mono font-semibold tabular-nums">{formatINR(totals.freeGoodsValue)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  Freight{totals.freightGstPct > 0 ? ` (+${totals.freightGstPct}% GST)` : ''}
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatINR(totals.freightAmount)}
                </span>
              </div>
              {taxType === 'CGST_SGST' ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">CGST Total</span>
                    <span className="font-mono font-semibold tabular-nums">{formatINR(totals.cgstAmount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">SGST Total</span>
                    <span className="font-mono font-semibold tabular-nums">{formatINR(totals.sgstAmount)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">IGST Total</span>
                  <span className="font-mono font-semibold tabular-nums">{formatINR(totals.igstAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-muted-foreground">
                <span>Round Off</span>
                <span className="font-mono tabular-nums">
                  {totals.roundOff >= 0 ? '+' : ''}
                  {totals.roundOff.toFixed(2)}
                </span>
              </div>

              <div
                className={`mt-2 flex items-center justify-between rounded-xl px-4 py-3 text-white shadow-sm ${
                  isAcquisition ? 'bg-[#0A2E2E]' : 'bg-[#0F1E3D]'
                }`}
              >
                <span
                  className={`text-xs font-extrabold uppercase tracking-wider ${
                    isAcquisition ? 'text-emerald-200' : 'text-sky-200'
                  }`}
                >
                  Grand Total
                </span>
                <span className="font-mono text-2xl font-black tabular-nums">
                  {formatINR(totals.grandTotal)}
                </span>
              </div>

              {/* Risk Warning Rollup (strictly gates Cost/Margin warnings on showMargins) */}
              {((showMargins &&
                (riskCounts.lossCount > 0 ||
                  riskCounts.lowMarginCount > 0 ||
                  riskCounts.costIncreasedCount > 0)) ||
                riskCounts.missingQtyCount > 0 ||
                riskCounts.aboveMrpCount > 0) && (
                <div className="mt-2 flex flex-wrap gap-1.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-2.5 text-[10.5px] font-bold">
                  {showMargins && riskCounts.lossCount > 0 && (
                    <span className="rounded bg-rose-600 px-2 py-0.5 text-white">
                      {riskCounts.lossCount} Loss Row{riskCounts.lossCount > 1 ? 's' : ''}
                    </span>
                  )}
                  {showMargins && riskCounts.lowMarginCount > 0 && (
                    <span className="rounded bg-amber-400 px-2 py-0.5 text-amber-950">
                      {riskCounts.lowMarginCount} Low Margin (&lt;25%)
                    </span>
                  )}
                  {showMargins && riskCounts.costIncreasedCount > 0 && (
                    <span className="rounded bg-orange-500 px-2 py-0.5 text-white">
                      {riskCounts.costIncreasedCount} Cost Revised ↑
                    </span>
                  )}
                  {riskCounts.missingQtyCount > 0 && (
                    <span className="rounded bg-blue-600 px-2 py-0.5 text-white">
                      {riskCounts.missingQtyCount} Missing Qty
                    </span>
                  )}
                  {riskCounts.aboveMrpCount > 0 && (
                    <span className="rounded bg-rose-700 px-2 py-0.5 text-white">
                      {riskCounts.aboveMrpCount} Rate &gt; MRP
                    </span>
                  )}
                </div>
              )}

              {compliance && compliance.creditLimit > 0 && compliance.outstanding + totals.grandTotal > compliance.creditLimit && !creditTrafficLight && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-2.5 text-[11px] font-medium text-rose-800 dark:text-rose-200">
                  <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>
                    Credit Alert: Outstanding ({formatINR(compliance.outstanding)}) + this PI exceeds limit ({formatINR(compliance.creditLimit)}).
                  </span>
                </div>
              )}

              {/* Proforma Credit Traffic Light & Shadow Governance (Partner CRM) */}
              {isPartnerCrm && creditTrafficLight && (
                <div
                  className={`rounded-xl border p-3 text-[11px] space-y-2 ${
                    creditTrafficLight.effectiveLight === 'red'
                      ? 'border-rose-300 dark:border-rose-800 bg-rose-50/75 dark:bg-rose-950/30 text-rose-900 dark:text-rose-100'
                      : creditTrafficLight.effectiveLight === 'amber'
                        ? 'border-amber-300 dark:border-amber-800 bg-amber-50/75 dark:bg-amber-950/30 text-amber-900 dark:text-amber-100'
                        : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-900 dark:text-emerald-100'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-extrabold">
                      <span
                        className={`inline-block size-2.5 rounded-full ${
                          creditTrafficLight.effectiveLight === 'red'
                            ? 'bg-rose-600'
                            : creditTrafficLight.effectiveLight === 'amber'
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                      />
                      <span className="uppercase tracking-wider">
                        Credit Light: {creditTrafficLight.effectiveLight.toUpperCase()} · Score {creditTrafficLight.creditScore}/100
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full border border-current/25 px-2 py-0.5 text-[9.5px] font-bold uppercase">
                        {creditTrafficLight.shadowModeActive ? 'Shadow Mode' : 'Enforced'}
                      </span>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          disabled={togglingShadowMode}
                          onClick={() => void handleToggleShadowMode()}
                          className="rounded border border-current/30 bg-white/60 dark:bg-slate-900/50 px-1.5 py-0.5 text-[9.5px] font-bold hover:opacity-85 cursor-pointer"
                        >
                          {creditTrafficLight.shadowModeActive ? 'Enable Enforce' : 'Set Shadow'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] tabular-nums opacity-90">
                    <span>Due: <strong>{formatINR(creditTrafficLight.outstanding)}</strong></span>
                    <span>
                      Limit:{' '}
                      <strong>
                        {creditTrafficLight.sanctionedLimit > 0
                          ? formatINR(creditTrafficLight.sanctionedLimit)
                          : 'Unset'}
                      </strong>
                    </span>
                    <span>Aging: <strong>{creditTrafficLight.maxOverdueDays}d</strong></span>
                    {creditTrafficLight.brokenPromisesCount > 0 && (
                      <span>Broken Promises: <strong>{creditTrafficLight.brokenPromisesCount}</strong></span>
                    )}
                  </div>
                  {creditTrafficLight.reasons.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[10.5px]">
                      {creditTrafficLight.reasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  )}
                  {creditTrafficLight.effectiveLight !== 'green' && (
                    <div className="grid grid-cols-1 gap-1.5 pt-1 border-t border-current/15">
                      <label className="flex items-center justify-between gap-2 text-[10.5px] font-semibold">
                        <span>Verified Payment Promise Date:</span>
                        <input
                          type="date"
                          value={verifiedPromiseDate}
                          onChange={(e) => setVerifiedPromiseDate(e.target.value)}
                          className="h-6 rounded border border-current/25 bg-white/80 dark:bg-slate-900 px-1.5 text-[10.5px] font-mono text-foreground"
                        />
                      </label>
                      {isSuperAdmin && (
                        <div className="space-y-1">
                          <label className="inline-flex items-center gap-1.5 text-[10.5px] font-bold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={creditOverrideEnabled}
                              onChange={(e) => setCreditOverrideEnabled(e.target.checked)}
                              className="size-3.5 rounded accent-slate-900"
                            />
                            Super Admin Override (permit billing)
                          </label>
                          {creditOverrideEnabled && (
                            <input
                              type="text"
                              value={creditOverrideReason}
                              onChange={(e) => setCreditOverrideReason(e.target.value)}
                              placeholder="Reason (e.g. RTGS UTR promised tomorrow)"
                              className="w-full h-7 rounded border border-current/30 bg-white/90 dark:bg-slate-900 px-2 text-[11px] text-foreground"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Missed Demand / Stockout Logger Trigger (Both Workspaces) */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-border bg-muted/25 px-3 py-2 text-[11px]">
                <span className="text-muted-foreground">
                  Party asked for out-of-stock / unavailable SKU?
                </span>
                <button
                  type="button"
                  onClick={() => setLostOrderModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[10.5px] font-bold text-amber-800 dark:text-amber-200 hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                >
                  <AlertTriangle className="size-3" /> Log Stockout / Lost Demand
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Pinned Sticky Bottom Action Bar (Save & Download right at the bottom!) */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-[0_-6px_24px_rgba(15,23,42,0.10)] lg:pl-[var(--crm-sidebar-w,15rem)]">
        <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-2 px-3 py-2.5 md:px-5">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Grand Total ({totals.billedLineCount} SKU · {totals.totalQty} Qty)
              </div>
              <div className="font-mono text-lg sm:text-xl font-black tabular-nums text-foreground leading-tight">
                {formatINR(totals.grandTotal)}
              </div>
            </div>
            {totals.freightAmount > 0 && (
              <span className="hidden sm:inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-1 text-[10.5px] font-semibold text-foreground tabular-nums">
                <Truck className="size-3 text-blue-600" />
                Freight {formatINR(totals.freightAmount)}
              </span>
            )}
            {showMargins && riskCounts.lossCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-[10.5px] font-bold text-white">
                <ShieldAlert className="size-3" /> {riskCounts.lossCount} Loss
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 px-3 text-xs font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
            >
              <MessageCircle className="size-3.5" />
              <span className="hidden sm:inline">WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background hover:bg-muted px-3 text-xs font-bold text-foreground cursor-pointer"
            >
              <Download className="size-3.5 text-emerald-600" />
              <span className="hidden sm:inline">Excel</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-700 bg-blue-600 hover:bg-blue-700 px-3.5 text-xs font-bold text-white shadow-sm cursor-pointer"
            >
              <Printer className="size-3.5" />
              Download PDF
            </button>
            <button
              ref={saveBtnRef}
              type="button"
              disabled={isSaving}
              onClick={() => void handleSave()}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl disabled:opacity-60 px-4 text-xs font-bold text-white shadow-sm cursor-pointer ${
                isAcquisition
                  ? 'bg-[#0A2E2E] hover:bg-[#134E4A]'
                  : 'bg-[#0F1E3D] hover:bg-[#1B3A6B]'
              }`}
            >
              <Save className="size-3.5" />
              {isSaving ? 'Saving...' : editingId ? 'Update & Save' : isAcquisition ? 'Save Lead Quote' : 'Save Proforma'}
            </button>

            {status === 'Converted' ? (
              <div className="inline-flex items-center gap-1.5">
                <span className="inline-flex h-9 items-center gap-1 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-3 text-xs font-extrabold text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                  Converted ✓
                </span>
                {isPartnerCrm && (lastSavedProforma?.convertedCustomerId || selectedCustomerId) && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        `/ledger/${lastSavedProforma?.convertedCustomerId || selectedCustomerId}`,
                      )
                    }
                    className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 text-xs font-bold text-white cursor-pointer"
                  >
                    Party Ledger
                    <ArrowUpRight className="size-3.5" />
                  </button>
                )}
              </div>
            ) : (
              editingId &&
              items.length > 0 &&
              status !== 'Cancelled' &&
              (isPartnerCrm || Boolean(selectedLead)) && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleTriggerCurrentSheetConvert()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3.5 text-xs font-extrabold text-white shadow-sm cursor-pointer"
                  title={
                    isAcquisition
                      ? 'Onboard Lead to Partner CRM & book LPI into Ledger + SKU Velocity'
                      : 'Convert saved PI into Live Sale (updates Party Ledger & SKU Velocity)'
                  }
                >
                  {isAcquisition ? (
                    <UserCheck className="size-3.5" />
                  ) : (
                    <FileCheck2 className="size-3.5" />
                  )}
                  {isAcquisition ? 'Convert & Onboard' : 'Convert to Sale'}
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* History Slide-Over Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
          <div className="flex h-full w-full max-w-md flex-col bg-card text-foreground shadow-2xl border-l border-border">
            <div
              className={`flex items-center justify-between border-b border-border px-4 py-3 text-white ${
                isAcquisition ? 'bg-[#0A2E2E]' : 'bg-[#0F1E3D]'
              }`}
            >
              <div>
                <h2 className="text-sm font-extrabold">
                  {isAcquisition ? 'Saved Lead Quote History' : 'Saved Proforma History'}
                </h2>
                <p className="text-[11px] text-slate-300">Load, duplicate, download PDF, or archive</p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="rounded-lg p-1.5 hover:bg-white/15 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex items-center gap-1.5 border-b border-border p-2.5">
              <button
                type="button"
                onClick={() => setHistoryScope('client')}
                className={`flex-1 rounded-lg py-1.5 text-xs font-bold cursor-pointer ${
                  historyScope === 'client'
                    ? isAcquisition
                      ? 'bg-emerald-600 text-white'
                      : 'bg-blue-600 text-white'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                {isAcquisition ? `This Lead (${activeEntityProformas.length})` : `This Client (${activeEntityProformas.length})`}
              </button>
              <button
                type="button"
                onClick={() => setHistoryScope('all')}
                className={`flex-1 rounded-lg py-1.5 text-xs font-bold cursor-pointer ${
                  historyScope === 'all'
                    ? isAcquisition
                      ? 'bg-emerald-600 text-white'
                      : 'bg-blue-600 text-white'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                {isAcquisition ? `All Leads (${workspaceProformas.length})` : `All Partners (${workspaceProformas.length})`}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {visibleHistoryList.length === 0 ? (
                <div className="py-12 text-center text-xs text-muted-foreground">
                  {isAcquisition
                    ? 'No saved lead quotes found yet.'
                    : 'No saved partner proformas found yet.'}
                </div>
              ) : (
                visibleHistoryList.map((pf) => (
                  <div
                    key={pf.id}
                    className="rounded-xl border border-border bg-background p-3 shadow-xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-extrabold text-foreground">
                            {pf.proformaNumber}
                          </span>
                          <span className={`rounded border px-1.5 py-0 text-[9.5px] font-bold ${STATUS_BADGE_MAP[pf.status]}`}>
                            {pf.status}
                          </span>
                        </div>
                        <div className="truncate text-xs font-semibold text-foreground/90 mt-0.5">
                          {pf.billToFirm}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground">
                          {formatShortDateIN(pf.createdAt)} · {pf.items.length} SKUs · {formatINR(pf.grandTotal)}
                        </div>
                      </div>
                      <ArrowUpRight className="size-3.5 text-muted-foreground shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
                      <button
                        type="button"
                        onClick={() => loadExistingProforma(pf, false)}
                        className="rounded-md bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-[10.5px] font-bold text-white cursor-pointer"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => loadExistingProforma(pf, true)}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-card hover:bg-muted px-2 py-1 text-[10.5px] font-semibold cursor-pointer"
                      >
                        <Copy className="size-3" /> Duplicate
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openProformaPrintWindow({
                            proforma: pf,
                            company,
                            generatedBy: actorName,
                            generatedByEmail: user?.email || '',
                            generatedByRole: userRole || 'executive',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-card hover:bg-muted px-2 py-1 text-[10.5px] font-semibold cursor-pointer"
                      >
                        <Printer className="size-3" /> PDF
                      </button>
                      {confirmDeleteId === pf.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteHistory(pf.id)}
                          className="ml-auto rounded-md bg-rose-600 px-2 py-1 text-[10.5px] font-bold text-white cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(pf.id)}
                          className="ml-auto rounded-md p-1 text-muted-foreground hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          title="Archive proforma"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* Floating 5-Second Row Delete Undo Pill (Ctrl+Z) */}
      {undoBannerEntry && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-900/95 px-4 py-2 text-xs font-semibold text-white shadow-2xl">
          <span>
            Removed <strong>{undoBannerEntry.row.brandName}</strong>
          </span>
          <button
            type="button"
            onClick={undoLastRemovedRow}
            className="rounded-lg bg-sky-500 hover:bg-sky-400 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 cursor-pointer"
          >
            Undo (Ctrl+Z)
          </button>
          <button
            type="button"
            onClick={() => setUndoBannerEntry(null)}
            className="text-slate-300 hover:text-white cursor-pointer"
            aria-label="Dismiss undo"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Clean High-Density Marg ERP Item Master Modal (Rate & MRP only, strict workspace wall) */}
      {(() => {
        const editingTargetIdx = editingTargetRowId
          ? items.findIndex((r) => r.rowId === editingTargetRowId)
          : -1;
        const editingTargetRow = editingTargetIdx >= 0 ? items[editingTargetIdx] : null;
        return (
          <MargProductSelectModal
            isOpen={margModalOpen}
            workspaceMode={workspaceMode}
            initialQuery={margInitialQuery}
            initialSelectedProductId={editingTargetRow?.productId || null}
            replaceRowLabel={
              editingTargetRow ? `Row ${editingTargetIdx + 1}: ${editingTargetRow.brandName}` : null
            }
            products={effectiveCatalog}
            rateResolver={resolveCatalogListRate}
            prevRateLookup={(p) => lookupClientPreviousRate(clientRateMemory, p.id, p.brandName)?.rate ?? null}
            prevDealLookup={(p) => lookupClientPreviousRate(clientRateMemory, p.id, p.brandName)}
            costIncreasedLookup={(p) =>
              showMargins && Boolean(lookupCostSignal(p.id, p.brandName)?.costIncreased)
            }
            costSignalLookup={(p) => (showMargins ? lookupCostSignal(p.id, p.brandName) : null)}
            isSuperAdmin={isPartnerCrm && isSuperAdmin}
            showAdminCost={showMargins}
            onSelect={handleMargModalSelectProduct}
            onSelectMultiple={handleMargModalSelectMultiple}
            onClose={() => {
              setMargModalOpen(false);
              setAddMenuOpen(false);
              setEditingTargetRowId(null);
              window.setTimeout(() => addInputRef.current?.focus(), 20);
            }}
          />
        );
      })()}

      {sharedModals}

      {/* Power Shortcut Modals (F5/*, F3/F6, F4, Alt+C, F10, F11, F1/?) */}
      {(() => {
        const revRow = reverseRateRowId ? items.find((r) => r.rowId === reverseRateRowId) : null;
        const schemeRow = schemePickerRowId ? items.find((r) => r.rowId === schemePickerRowId) : null;
        const taxableBeforeBillDisc = items.reduce(
          (sum, r) => (r.qtyInput && r.qtyInput > 0 ? sum + r.taxableAmount : sum),
          0,
        );
        return (
          <>
            <ReverseNetRateModal
              isOpen={Boolean(revRow)}
              brandName={revRow?.brandName || ''}
              currentRate={revRow?.appliedRate || 0}
              gstPct={revRow?.gstPct || 5}
              onApply={(baseRate) => {
                if (revRow) {
                  updateRow(revRow.rowId, { appliedRate: baseRate });
                  const targetId = revRow.rowId;
                  setReverseRateRowId(null);
                  window.setTimeout(() => focusCell(targetId, 'disc'), 20);
                }
              }}
              onClose={() => {
                const targetId = revRow?.rowId;
                setReverseRateRowId(null);
                if (targetId) window.setTimeout(() => focusCell(targetId, 'rate'), 20);
              }}
            />

            <PharmaSchemePickerModal
              isOpen={Boolean(schemeRow)}
              brandName={schemeRow?.brandName || ''}
              currentQty={schemeRow?.qtyInput || 0}
              currentScheme={schemeRow?.schemeLabel || '10+1'}
              onApply={(schemeLabel, freeQty) => {
                if (schemeRow) {
                  setManualFreeRows((prev) => {
                    const next = new Set(prev);
                    next.delete(schemeRow.rowId);
                    return next;
                  });
                  updateRow(schemeRow.rowId, { schemeLabel, freeQty });
                  const targetId = schemeRow.rowId;
                  setSchemePickerRowId(null);
                  window.setTimeout(() => focusCell(targetId, 'rate'), 20);
                }
              }}
              onClose={() => {
                const targetId = schemeRow?.rowId;
                setSchemePickerRowId(null);
                if (targetId) window.setTimeout(() => focusCell(targetId, 'qty'), 20);
              }}
            />

            <BillDiscountModal
              isOpen={billDiscountOpen}
              spec={billDiscount}
              taxableBeforeBillDisc={taxableBeforeBillDisc}
              onApply={(next) => {
                setBillDiscount(next);
                setBillDiscountOpen(false);
                const amt = computeBillDiscountAmount(taxableBeforeBillDisc, next);
                addToast(
                  amt > 0
                    ? `Bill Cash Discount applied (− ${formatINR(amt)})`
                    : 'Bill Cash Discount cleared',
                  'info',
                );
                window.setTimeout(() => focusBlankRow(), 20);
              }}
              onClose={() => {
                setBillDiscountOpen(false);
                window.setTimeout(() => focusBlankRow(), 20);
              }}
            />

            <CopyPreviousProformaModal
              isOpen={copyProformaOpen}
              workspaceMode={workspaceMode}
              proformas={workspaceProformas}
              onCloneItems={handleCopyPreviousItems}
              onClose={() => {
                setCopyProformaOpen(false);
                window.setTimeout(() => focusBlankRow(), 20);
              }}
            />

            <GstSlabSummaryModal
              isOpen={gstSummaryOpen}
              totals={totals}
              taxType={taxType}
              onClose={() => setGstSummaryOpen(false)}
            />

            <ShareExportHubModal
              isOpen={shareHubOpen}
              onDownloadPdf={handleDownloadPdf}
              onExportExcel={() => void handleExportExcel()}
              onCopyWhatsApp={() => void handleCopyWhatsApp()}
              onClose={() => setShareHubOpen(false)}
            />

            <KeyboardCheatSheetModal
              isOpen={cheatSheetOpen}
              onClose={() => setCheatSheetOpen(false)}
            />
          </>
        );
      })()}

      {dealHistoryTargetRow && (
        <LastDealHistoryPopover
          brandName={dealHistoryTargetRow.brandName}
          entityLabel={isAcquisition ? 'Lead' : 'Party'}
          deals={selectedRowDeals}
          onApplyRate={(rate, source) => {
            const targetId = dealHistoryTargetRow.rowId;
            updateRow(targetId, {
              appliedRate: rate,
              rateSource: source === 'Invoice' ? 'last_invoice' : 'last_proforma',
            });
            setDealHistoryTargetRow(null);
            window.setTimeout(() => {
              rateRefs.current[targetId]?.focus();
              rateRefs.current[targetId]?.select();
            }, 20);
          }}
          onClose={() => setDealHistoryTargetRow(null)}
        />
      )}

      <UnsavedChangesDialog
        isOpen={unsavedPromptOpen}
        isSaving={isSaving}
        onSaveAndReturn={() => void handleSave(undefined, true)}
        onDiscardChanges={returnToRegisterNow}
        onContinueEditing={() => {
          setUnsavedPromptOpen(false);
          window.setTimeout(() => addInputRef.current?.focus(), 20);
        }}
      />

      {/* Marg ERP-style Save Proforma Confirmation Prompt */}
      {margSavePromptOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key.toLowerCase() === 'n') {
              e.preventDefault();
              e.stopPropagation();
              setMargSavePromptOpen(false);
              window.setTimeout(() => addInputRef.current?.focus(), 20);
            } else if (e.key === 'Enter' || e.key.toLowerCase() === 'y' || e.key.toLowerCase() === 's') {
              e.preventDefault();
              e.stopPropagation();
              setMargSavePromptOpen(false);
              void handleSave();
            } else if (e.key.toLowerCase() === 'p') {
              e.preventDefault();
              e.stopPropagation();
              setMargSavePromptOpen(false);
              handleDownloadPdf();
            } else if (e.key.toLowerCase() === 'f') {
              e.preventDefault();
              e.stopPropagation();
              setMargSavePromptOpen(false);
              jumpToFreight();
            }
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
            <div className="border-b border-border bg-muted/50 px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-foreground">
                  {isAcquisition ? 'Save Lead Proforma?' : 'Save Proforma?'}
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  {totals.billedLineCount}/{totals.lineCount} billed · Grand Total{' '}
                  <strong className="font-mono text-foreground">{formatINR(totals.grandTotal)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMargSavePromptOpen(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-1 gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setMargSavePromptOpen(false);
                  void handleSave();
                }}
                className={`inline-flex h-10 items-center justify-between rounded-xl px-4 text-xs font-bold text-white cursor-pointer ${
                  isAcquisition
                    ? 'bg-[#0A2E2E] hover:bg-[#134E4A]'
                    : 'bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Save className="size-3.5" /> Yes, Save Proforma
                </span>
                <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">Enter / Y</kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMargSavePromptOpen(false);
                  handleDownloadPdf();
                }}
                className="inline-flex h-10 items-center justify-between rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 px-4 text-xs font-bold text-blue-800 dark:text-blue-200 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Printer className="size-3.5" /> Download PDF / Print
                </span>
                <kbd className="rounded border border-blue-300 dark:border-blue-700 px-1.5 py-0.5 font-mono text-[10px]">P</kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMargSavePromptOpen(false);
                  jumpToFreight();
                }}
                className="inline-flex h-10 items-center justify-between rounded-xl border border-border bg-background hover:bg-muted px-4 text-xs font-semibold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Truck className="size-3.5" /> Add Freight / Transporter
                </span>
                <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px]">F</kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMargSavePromptOpen(false);
                  window.setTimeout(() => addInputRef.current?.focus(), 20);
                }}
                className="inline-flex h-9 items-center justify-between rounded-xl px-4 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <span>No, Keep Editing</span>
                <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px]">Esc / N</kbd>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stockout / Lost-Order Attribution Modal */}
      {lostOrderModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setLostOrderModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3">
              <div>
                <h3 className="text-sm font-extrabold text-foreground">
                  Log Stockout / Missed SKU Demand
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Feeds Purchase Reorder Queue with true lost rupee demand (30d).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLostOrderModalOpen(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveLostOrder(e)} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-foreground mb-1">
                  Product / Requested Brand *
                </label>
                <input
                  type="text"
                  list="madrosc-lost-sku-datalist"
                  value={lostBrandName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLostBrandName(val);
                    const hit = appProducts.find(
                      (p) => (p.brandName || '').toLowerCase() === val.trim().toLowerCase(),
                    );
                    setLostProductId(hit?.id || '');
                  }}
                  placeholder="Type brand or salt requested by party..."
                  className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground"
                  autoFocus
                />
                <datalist id="madrosc-lost-sku-datalist">
                  {appProducts.slice(0, 300).map((p) => (
                    <option key={p.id} value={p.brandName} />
                  ))}
                </datalist>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-foreground mb-1">
                    Reason
                  </label>
                  <select
                    value={lostReasonCode}
                    onChange={(e) =>
                      setLostReasonCode(e.target.value as LostOrderEventInput['reasonCode'])
                    }
                    className="w-full h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
                  >
                    <option value="out_of_stock">Out of Stock</option>
                    <option value="short_expiry">Short Expiry Rejected</option>
                    <option value="rate_gap">Rate Gap</option>
                    <option value="not_in_catalog">Not in Catalog</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-foreground mb-1">
                    Missed Boxes
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={lostBoxes}
                    onChange={(e) => setLostBoxes(e.target.value)}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 font-mono font-bold text-xs text-foreground tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-foreground mb-1">
                  Note (optional)
                </label>
                <input
                  type="text"
                  value={lostNotes}
                  onChange={(e) => setLostNotes(e.target.value)}
                  placeholder="e.g. Party wanted 30 boxes urgent today"
                  className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setLostOrderModalOpen(false)}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingLostOrder}
                  className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                >
                  {savingLostOrder ? 'Logging...' : 'Log Missed Demand'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerProformaPage;
