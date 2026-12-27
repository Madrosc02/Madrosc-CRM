import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  History,
  Keyboard,
  MessageCircle,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useLeads } from '../contexts/LeadsContext';
import { useToast } from '../contexts/ToastContext';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { useCanonicalProducts } from '../hooks/useCanonicalProducts';
import { formatINR } from '../lib/currencyFormat';
import { computeDefaultFreeQty, numberToIndianWords } from '../lib/leadsEngine';
import { extractPartnerMeta, isValidGstin } from '../lib/partnerMetadata';
import { openProformaPrintWindow } from '../lib/proformaPrint';
import { searchProductsSmart } from '../lib/smartProductSearch';
import { MargProductSelectModal } from '../components/leads/MargProductSelectModal';
import { loadPcdProductOverrides } from '../lib/pcdUnitEconomics';
import { supabase } from '../lib/supabase';
import { sanitizePharmaText } from '../lib/textSanitizer';
import { getEnterpriseSettings } from '../lib/workspace';
import { logCrmActivity } from '../services/activityLogger';
import { softDeleteLeadProformaInDb } from '../services/leadsApi';
import {
  evaluateProformaGuardrailsOnServer,
  fetchProformaCostSignals,
  type FetchCostSignalsResult,
} from '../services/proformaGuardrailApi';
import {
  buildClientRateMemoryMap,
  buildPartnerWhatsAppText,
  computePartnerProformaTotals,
  createPartnerRowFromProduct,
  detectTaxTypeForSupply,
  evaluateRowGuardrail,
  exportPartnerProformaXlsx,
  formatShortDateIN,
  lookupClientPreviousRate,
  nextPartnerProformaNumber,
  normProductKey,
  recalcPartnerRow,
  type PartnerProformaRow,
  type ProductCostSignal,
  type ServerGuardrailResult,
} from '../lib/partnerProforma';
import type { Customer, Invoice, LeadProforma, PitchCatalogProduct, ProformaStatus } from '../types';

const STATUS_BADGE_MAP: Record<ProformaStatus, string> = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
  'Pending Approval': 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
  Shared: 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700',
  Converted: 'bg-violet-50 text-violet-700 border-violet-300 dark:bg-violet-950/50 dark:text-violet-200 dark:border-violet-700',
};

const DRAFT_STORAGE_PREFIX = 'madrosc_partner_pi_draft_v1';

interface SavedDraftPayload {
  savedAt: string;
  customerId: string;
  proformaNumber: string;
  status: ProformaStatus;
  taxType: 'CGST_SGST' | 'IGST';
  validityDays: number;
  paymentTerms: string;
  notes: string;
  freightAmount: number;
  freightGstPct: number;
  freightNote: string;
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

const PartnerProformaPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { customers, invoices, products: appProducts, userSettings, isDemoMode } = useApp();
  const { user, userDisplayName, userRole } = useAuth();
  const { isSuperAdmin, hasPurchaseAccess } = useUserPermissions();
  const { addToast } = useToast();
  const { leadProformas, saveLeadProforma } = useLeads();
  const { products: canonicalProducts } = useCanonicalProducts();

  const company = useMemo(
    () => ({
      ...getEnterpriseSettings().company,
      ...(userSettings?.enterpriseSettings?.company || {}),
    }),
    [userSettings],
  );
  const actorName = userDisplayName || user?.email?.split('@')[0] || 'Executive';

  // Super Admin screen-share-safe toggle — STRICTLY hidden by default on every load
  const [showAdminCostCols, setShowAdminCostCols] = useState(false);

  // Cost signals (numeric ₹ strictly null for non-Super-Admin from PostgreSQL RPC)
  const [costSignals, setCostSignals] = useState<FetchCostSignalsResult>({
    signals: [],
    byProductId: new Map(),
    byBrandKey: new Map(),
    source: 'unavailable',
  });
  const [serverGuardrails, setServerGuardrails] = useState<Map<string, ServerGuardrailResult>>(new Map());

  // Load cost signals once
  useEffect(() => {
    let active = true;
    void fetchProformaCostSignals({
      isSuperAdmin,
      hasPurchaseAccess,
      isDemoMode,
    }).then((res) => {
      if (active) setCostSignals(res);
    });
    return () => {
      active = false;
    };
  }, [isSuperAdmin, hasPurchaseAccess, isDemoMode]);

  // Live override tick (refreshes when user edits product rates/MRP on /products)
  const [overrideTick, setOverrideTick] = useState(0);
  useEffect(() => {
    const onUpdate = () => setOverrideTick((t) => t + 1);
    window.addEventListener('pcd-product-overrides-updated', onUpdate);
    return () => window.removeEventListener('pcd-product-overrides-updated', onUpdate);
  }, []);

  // Latest non-cost batch MRP/PTS/PTR from Marg Daily Sync (product_batches)
  const [batchPricingMap, setBatchPricingMap] = useState<
    Map<string, { mrp: number; ptr: number; pts: number }>
  >(new Map());
  useEffect(() => {
    if (isDemoMode) {
      setBatchPricingMap(new Map());
      return;
    }
    let active = true;
    void supabase
      .from('product_batches')
      .select('product_id, mrp, ptr, pts, last_synced_at')
      .order('last_synced_at', { ascending: false })
      .limit(2000)
      .then(
        ({ data, error }) => {
          if (!active || error || !Array.isArray(data)) return;
          const next = new Map<string, { mrp: number; ptr: number; pts: number }>();
          for (const row of data) {
            const pid = row.product_id as string;
            if (!pid) continue;
            const prev = next.get(pid) || { mrp: 0, ptr: 0, pts: 0 };
            const bMrp = Number(row.mrp) || 0;
            const bPtr = Number(row.ptr) || 0;
            const bPts = Number(row.pts) || 0;
            if (prev.mrp <= 0 && bMrp > 0) prev.mrp = bMrp;
            if (prev.ptr <= 0 && bPtr > 0) prev.ptr = bPtr;
            if (prev.pts <= 0 && bPts > 0) prev.pts = bPts;
            next.set(pid, prev);
          }
          setBatchPricingMap(next);
        },
        () => {
          // Ignore if product_batches table is unavailable
        },
      );
    return () => {
      active = false;
    };
  }, [isDemoMode]);

  // Catalog map (Rate List fallback using appProducts.purchaseRate = legacy Franchise Selling Rate + /products overrides)
  const appProductRateMap = useMemo(() => {
    const m = new Map<string, number>();
    const overrides = loadPcdProductOverrides();
    for (const p of appProducts || []) {
      const ov = overrides[p.id] || {};
      const rate =
        Number(ov.netPcdRate) > 0
          ? Number(ov.netPcdRate)
          : Number(ov.pts) > 0
            ? Number(ov.pts)
            : Number(ov.ptr) > 0
              ? Number(ov.ptr)
              : Number(p.purchaseRate) || 0;
      if (rate > 0) {
        m.set(`id:${p.id}`, rate);
        const bk = normProductKey(p.brandName);
        if (bk) m.set(`name:${bk}`, rate);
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
              ptr: Number(p.purchaseRate) || 0,
              pts: Number(p.purchaseRate) || 0,
              schemeLabel: 'Net',
              stockQty: null,
              stockStatus: 'In Stock' as const,
              clinicalUses: p.clinicalUses || [],
              lifecycleTag: p.lifecycleTag || 'Standard',
              peakSeasonMonths: p.peakSeasonMonths || [],
              indicationSummary: p.indicationSummary,
              searchKeywords: p.searchKeywords || [],
              status: p.status,
            }));

    // Strictly drop blank/ghost product rows and enrich missing MRP / Rate from products, product_batches, & /products overrides
    // (NEVER reads landingCost or vendorName from overrides.)
    return baseList
      .filter((p) => String(p.brandName || '').trim().length > 0 && p.status !== 'Inactive')
      .map((p) => {
        const cleanBrand = String(p.brandName || '').trim();
        const ap = appById.get(p.id) || appByName.get(normProductKey(cleanBrand));
        const batch = batchPricingMap.get(p.id) || (ap ? batchPricingMap.get(ap.id) : undefined);
        const ov = overrides[p.id] || (ap ? overrides[ap.id] : undefined) || {};

        const mrp =
          Number(p.mrp) > 0
            ? Number(p.mrp)
            : Number(batch?.mrp) > 0
              ? Number(batch!.mrp)
              : Number(ap?.mrp) > 0
                ? Number(ap!.mrp)
                : 0;

        const rawAppRate = Number(ap?.purchaseRate) || 0;
        const appRateIsSelling = rawAppRate > 0 && (mrp <= 0 || rawAppRate >= mrp * 0.35);

        const ovNetRate = Number(ov.netPcdRate) > 0 ? Number(ov.netPcdRate) : 0;
        const ovPts = Number(ov.pts) > 0 ? Number(ov.pts) : 0;
        const ovPtr = Number(ov.ptr) > 0 ? Number(ov.ptr) : 0;

        const pts =
          Number(p.pts) > 0
            ? Number(p.pts)
            : ovNetRate > 0
              ? ovNetRate
              : ovPts > 0
                ? ovPts
                : Number(batch?.pts) > 0
                  ? Number(batch!.pts)
                  : Number(p.ptr) > 0
                    ? Number(p.ptr)
                    : Number(batch?.ptr) > 0
                      ? Number(batch!.ptr)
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
              : Number(batch?.ptr) > 0
                ? Number(batch!.ptr)
                : pts;

        const schemeLabel =
          p.schemeLabel && p.schemeLabel !== 'Net'
            ? p.schemeLabel
            : ov.schemeLabel
              ? String(ov.schemeLabel).trim()
              : p.schemeLabel || 'Net';

        return {
          ...p,
          brandName: cleanBrand,
          composition: p.composition || ap?.composition || '',
          packing: p.packing || ap?.packing || '',
          hsnCode: p.hsnCode || ap?.hsnCode || '30049099',
          gstPercentage:
            Number(p.gstPercentage) > 0
              ? Number(p.gstPercentage)
              : Number(ov.gstPercentage) > 0
                ? Number(ov.gstPercentage)
                : Number(ap?.gstPercentage) || 5,
          mrp,
          pts,
          ptr,
          schemeLabel,
        };
      })
      .sort((a, b) => a.brandName.localeCompare(b.brandName, undefined, { sensitivity: 'base' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonicalProducts, appProducts, batchPricingMap, overrideTick]);

  // Active URL params & selected client
  const paramCustomerId = searchParams.get('customerId') || '';
  const paramProformaId = searchParams.get('proformaId') || '';

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(paramCustomerId);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerMenuOpen, setCustomerMenuOpen] = useState(false);

  const selectedCustomer: Customer | null = useMemo(() => {
    if (!selectedCustomerId) return null;
    return customers.find((c) => c.id === selectedCustomerId) || null;
  }, [customers, selectedCustomerId]);

  const partnerMeta = useMemo(
    () => (selectedCustomer ? extractPartnerMeta(selectedCustomer) : null),
    [selectedCustomer],
  );

  // Saved partner proformas (filtered to non-deleted)
  const partnerProformas = useMemo(
    () => leadProformas.filter((p) => !p.deletedAt && (p.entityContext === 'CLIENT' || Boolean(p.customerId))),
    [leadProformas],
  );

  const clientProformas = useMemo(
    () =>
      selectedCustomer
        ? partnerProformas.filter((p) => p.customerId === selectedCustomer.id)
        : [],
    [partnerProformas, selectedCustomer],
  );

  // Smart client previous-rate memory (Invoices beat Proformas)
  const clientRateMemory = useMemo(
    () =>
      selectedCustomer
        ? buildClientRateMemoryMap(
            selectedCustomer.id,
            (invoices || []) as Invoice[],
            partnerProformas,
          )
        : new Map(),
    [selectedCustomer, invoices, partnerProformas],
  );

  // Document form state
  const [editingId, setEditingId] = useState('');
  const [editingRevisionNo, setEditingRevisionNo] = useState(1);
  const [proformaNumber, setProformaNumber] = useState(() => nextPartnerProformaNumber(leadProformas));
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

  // Inline Marg-style product picker state
  const [addSearch, setAddSearch] = useState('');
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [addDropdownStyle, setAddDropdownStyle] = useState<React.CSSProperties | null>(null);
  const [margModalOpen, setMargModalOpen] = useState(false);
  const [margInitialQuery, setMargInitialQuery] = useState('');
  const [autoOpenNextItem, setAutoOpenNextItem] = useState(true);
  const [margSavePromptOpen, setMargSavePromptOpen] = useState(false);

  // Refs for Marg-style keyboard navigation
  const customerBoxRef = useRef<HTMLDivElement | null>(null);
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const addContainerRef = useRef<HTMLDivElement | null>(null);
  const addDropdownRef = useRef<HTMLDivElement | null>(null);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const freeRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rateRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const discRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const freightSectionRef = useRef<HTMLDivElement | null>(null);
  const freightInputRef = useRef<HTMLInputElement | null>(null);
  const freightGstRef = useRef<HTMLSelectElement | null>(null);
  const freightNoteRef = useRef<HTMLInputElement | null>(null);
  const saveBtnRef = useRef<HTMLButtonElement | null>(null);

  // Click-outside close for dropdowns
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (customerBoxRef.current && !customerBoxRef.current.contains(target)) {
        setCustomerMenuOpen(false);
      }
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

  const resetForCustomer = useCallback(
    (cust: Customer | null) => {
      setEditingId('');
      setEditingRevisionNo(1);
      setProformaNumber(nextPartnerProformaNumber(leadProformas));
      setStatus('Draft');
      setItems([]);
      setManualFreeRows(new Set());
      setFreightAmount(0);
      setFreightGstPct(0);
      setFreightNote('');
      setLastSavedProforma(null);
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

      // Check local draft
      try {
        const key = `${DRAFT_STORAGE_PREFIX}:${user?.id || 'anon'}:${cust.id}`;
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
    [company, leadProformas, user?.id],
  );

  const loadExistingProforma = useCallback(
    (p: LeadProforma, duplicate = false) => {
      if (p.customerId) {
        setSelectedCustomerId(p.customerId);
      }
      setEditingId(duplicate ? '' : p.id);
      setEditingRevisionNo(duplicate ? 1 : p.revisionNo || 1);
      setProformaNumber(duplicate ? nextPartnerProformaNumber(leadProformas) : p.proformaNumber);
      setStatus(duplicate ? 'Draft' : p.status);
      setTaxType(p.taxType || 'IGST');
      setValidityDays(p.validityDays || 7);
      setPaymentTerms(p.paymentTerms || '');
      setNotes(p.notes || '');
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
    [leadProformas],
  );

  // Hydrate once on URL change
  useEffect(() => {
    if (paramProformaId) {
      const found = leadProformas.find((p) => p.id === paramProformaId);
      if (found) {
        loadExistingProforma(found, false);
        return;
      }
    }
    if (paramCustomerId && customers.length > 0) {
      const cust = customers.find((c) => c.id === paramCustomerId) || null;
      if (cust) {
        setSelectedCustomerId(cust.id);
        resetForCustomer(cust);
        window.setTimeout(() => addInputRef.current?.focus(), 100);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramProformaId, paramCustomerId, customers.length > 0]);

  // Auto-save working draft to localStorage
  useEffect(() => {
    if (!selectedCustomerId || items.length === 0 || editingId) return;
    try {
      const key = `${DRAFT_STORAGE_PREFIX}:${user?.id || 'anon'}:${selectedCustomerId}`;
      const payload: SavedDraftPayload = {
        savedAt: new Date().toISOString(),
        customerId: selectedCustomerId,
        proformaNumber,
        status,
        taxType,
        validityDays,
        paymentTerms,
        notes,
        freightAmount,
        freightGstPct,
        freightNote,
        items,
      };
      localStorage.setItem(key, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }, [
    selectedCustomerId,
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
    items,
  ]);

  // Server-side guardrail evaluation for non-Super-Admin (or when admin lacks local cost cache)
  useEffect(() => {
    if (items.length === 0) {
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
  }, [items, isSuperAdmin, isDemoMode, costSignals.signals.length]);

  const lookupCostSignal = useCallback(
    (productId: string, brandName: string): ProductCostSignal | null => {
      if (productId && costSignals.byProductId.has(productId)) {
        return costSignals.byProductId.get(productId) || null;
      }
      const bk = normProductKey(brandName);
      if (bk && costSignals.byBrandKey.has(bk)) {
        return costSignals.byBrandKey.get(bk) || null;
      }
      return null;
    },
    [costSignals],
  );

  // Guardrail evaluation per row
  const rowEvaluations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateRowGuardrail>>();
    for (const row of items) {
      const sig = lookupCostSignal(row.productId, row.brandName);
      const srv = serverGuardrails.get(row.rowId) || null;
      map.set(
        row.rowId,
        evaluateRowGuardrail({
          appliedRate: row.appliedRate,
          discountPct: row.discountPct,
          qtyInput: row.qtyInput,
          freeQty: row.freeQty,
          costSignal: sig,
          serverResult: srv,
          isSuperAdmin,
        }),
      );
    }
    return map;
  }, [items, lookupCostSignal, serverGuardrails, isSuperAdmin]);

  // Totals
  const totals = useMemo(
    () =>
      computePartnerProformaTotals({
        items,
        taxType,
        freightAmount,
        freightGstPct,
      }),
    [items, taxType, freightAmount, freightGstPct],
  );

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

  // Client autocomplete
  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    const list = q
      ? customers.filter((c) =>
          [c.firmName, c.name, c.personName, c.district, c.state, c.contact, c.phone]
            .filter(Boolean)
            .some((f) => String(f).toLowerCase().includes(q)),
        )
      : customers;
    return list.slice(0, 30);
  }, [customers, customerSearch]);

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

  const selectCustomer = (cust: Customer) => {
    setSelectedCustomerId(cust.id);
    setCustomerSearch('');
    setCustomerMenuOpen(false);
    setSearchParams({ customerId: cust.id }, { replace: true });
    resetForCustomer(cust);
    window.setTimeout(() => addInputRef.current?.focus(), 80);
  };

  const addProductRow = (product: PitchCatalogProduct) => {
    const rowId = makeRowId();
    const appRate =
      appProductRateMap.get(`id:${product.id}`) ||
      appProductRateMap.get(`name:${normProductKey(product.brandName)}`) ||
      0;
    const prev = lookupClientPreviousRate(clientRateMemory, product.id, product.brandName);
    const newRow = createPartnerRowFromProduct({
      rowId,
      product,
      appProductRate: appRate,
      clientMemory: prev,
    });
    setItems((prevItems) => [...prevItems, newRow]);
    setAddSearch('');
    setAddMenuOpen(false);
    setMargModalOpen(false);
    setMargInitialQuery('');
    // Focus blank Qty immediately — NEVER invent a default quantity
    window.setTimeout(() => {
      qtyRefs.current[rowId]?.focus();
    }, 30);
  };

  const updateRow = (rowId: string, patch: Partial<PartnerProformaRow>) => {
    setItems((prev) =>
      prev.map((row) => (row.rowId === rowId ? recalcPartnerRow({ ...row, ...patch }) : row)),
    );
  };

  const removeRow = (rowId: string) => {
    setItems((prev) => prev.filter((r) => r.rowId !== rowId));
    setManualFreeRows((prev) => {
      const next = new Set(prev);
      next.delete(rowId);
      return next;
    });
  };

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
      });

      const finalStatus = overrideStatus || status;
      return {
        id: editingId || undefined,
        proformaNumber: proformaNumber.trim() || nextPartnerProformaNumber(leadProformas),
        leadId: null,
        customerId: selectedCustomerId || null,
        entityContext: 'CLIENT' as const,
        billToFirm: billToFirm.trim() || selectedCustomer?.firmName || 'Unnamed Partner',
        billToContact: billToContact.trim() || 'Proprietor',
        billToPhone: billToPhone.trim(),
        billToAddress: billToAddress.trim(),
        billToDistrict: billToDistrict.trim(),
        billToState: billToState.trim(),
        billToGstin: billToGstin.trim() || null,
        billToDl20b: billToDl20b.trim() || null,
        billToDl21b: billToDl21b.trim() || null,
        rateBasis: 'PTR' as const,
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
        notes: notes.trim(),
        status: finalStatus,
        approvalId: null,
        createdBy: actorName,
      };
    },
    [
      items,
      taxType,
      freightAmount,
      freightGstPct,
      freightNote,
      status,
      editingId,
      proformaNumber,
      leadProformas,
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
      addToast('Please select a Partner / Client before saving.', 'error');
      customerBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
    return true;
  };

  const handleSave = async (overrideStatus?: ProformaStatus) => {
    if (!validateBeforeOutput()) return;
    setIsSaving(true);
    try {
      const payload = buildProformaPayload(overrideStatus);
      const saved = await saveLeadProforma(payload);
      setEditingId(saved.id);
      setEditingRevisionNo(saved.revisionNo || 1);
      setProformaNumber(saved.proformaNumber);
      setStatus(saved.status);
      setLastSavedProforma(saved);
      setSavedDraftBanner(null);

      // Clear localStorage draft after successful DB save
      if (selectedCustomerId) {
        try {
          localStorage.removeItem(`${DRAFT_STORAGE_PREFIX}:${user?.id || 'anon'}:${selectedCustomerId}`);
        } catch {
          // ignore
        }
      }

      if (selectedCustomerId && !isDemoMode) {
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
    } catch (err: any) {
      addToast(err?.message || 'Failed to save proforma invoice.', 'error');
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
      isPendingApprovalWatermark: snap.status === 'Pending Approval' || riskCounts.lossCount > 0,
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
    const text = buildPartnerWhatsAppText(buildPreviewSnapshot(), company);
    try {
      await navigator.clipboard.writeText(text);
      addToast('WhatsApp quote copied (Rate & MRP only).', 'success');
    } catch {
      addToast('Clipboard permission denied.', 'error');
    }
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await softDeleteLeadProformaInDb(id, 'Removed from Partner Proforma history');
      setDeletedIdsLocal((prev) => new Set(prev).add(id));
      setConfirmDeleteId(null);
      if (editingId === id) {
        resetForCustomer(selectedCustomer);
      }
      addToast('Proforma moved to archive.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to delete proforma.', 'error');
    }
  };

  // Global keyboard shortcuts (Marg ERP Esc finish/back flow, F2 Product Master, Ctrl+S, Ctrl+P, End, Alt+F)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (margSavePromptOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setMargSavePromptOpen(false);
          window.setTimeout(() => addInputRef.current?.focus(), 20);
        } else if (e.key === 'Enter' || e.key.toLowerCase() === 's') {
          e.preventDefault();
          setMargSavePromptOpen(false);
          void handleSave();
        } else if (e.key.toLowerCase() === 'p') {
          e.preventDefault();
          setMargSavePromptOpen(false);
          handleDownloadPdf();
        } else if (e.key.toLowerCase() === 'f') {
          e.preventDefault();
          setMargSavePromptOpen(false);
          jumpToFreight();
        }
        return;
      }

      if (e.key === 'Escape') {
        // 1. Close open overlays/dropdowns first (handled inside MargProductSelectModal when open)
        if (margModalOpen) return;
        if (historyOpen) {
          e.preventDefault();
          setHistoryOpen(false);
          return;
        }
        if (customerMenuOpen) {
          e.preventDefault();
          setCustomerMenuOpen(false);
          return;
        }
        if (addMenuOpen) {
          e.preventDefault();
          setAddMenuOpen(false);
          return;
        }
        // 2. From any row cell -> back out to product entry bar (Marg ERP step-back)
        const active = document.activeElement as HTMLElement | null;
        if (active && active !== addInputRef.current && active.tagName === 'INPUT') {
          const isFreightInput =
            active === freightInputRef.current || active === freightNoteRef.current;
          if (!isFreightInput) {
            e.preventDefault();
            addInputRef.current?.focus();
            return;
          }
        }
        // 3. From search bar with typed text -> clear query first
        if (active === addInputRef.current && addSearch.trim()) {
          e.preventDefault();
          setAddSearch('');
          return;
        }
        // 4. Marg ERP classic Esc-to-Finish: prompt Save / Print PDF / Freight
        if (items.length > 0) {
          e.preventDefault();
          setMargSavePromptOpen(true);
        }
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        setAddMenuOpen(false);
        setMargInitialQuery(addSearch.trim());
        setMargModalOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handleDownloadPdf();
      } else if ((e.ctrlKey && e.key === 'Enter') || (e.altKey && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        jumpToFreight();
      } else if (e.key === 'End' && !margModalOpen && !(e.target instanceof HTMLTextAreaElement)) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' || (e.target as HTMLInputElement).value === '') {
          e.preventDefault();
          jumpToFreight();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Compliance check for selected partner
  const compliance = useMemo(() => {
    if (!selectedCustomer || !partnerMeta) return null;
    const gstOk = isValidGstin(billToGstin);
    const dl20Ok = Boolean(partnerMeta.dl20bExpiry) && !isDateExpired(partnerMeta.dl20bExpiry);
    const dl21Ok = Boolean(partnerMeta.dl21bExpiry) && !isDateExpired(partnerMeta.dl21bExpiry);
    const issues: string[] = [];
    if (!billToGstin) issues.push('GSTIN missing');
    else if (!gstOk) issues.push('Invalid GSTIN');
    if (!partnerMeta.dl20bExpiry) issues.push('DL 20B missing');
    else if (!dl20Ok) issues.push('DL 20B expired');
    if (!partnerMeta.dl21bExpiry) issues.push('DL 21B missing');
    else if (!dl21Ok) issues.push('DL 21B expired');
    return {
      ok: issues.length === 0,
      issues,
      creditLimit: Number(partnerMeta.creditLimit) || 0,
      outstanding: Number(selectedCustomer.outstandingBalance) || 0,
    };
  }, [selectedCustomer, partnerMeta, billToGstin]);

  const visibleHistoryList = useMemo(() => {
    const base = historyScope === 'client' && selectedCustomer ? clientProformas : partnerProformas;
    return base.filter((p) => !deletedIdsLocal.has(p.id));
  }, [historyScope, selectedCustomer, clientProformas, partnerProformas, deletedIdsLocal]);

  return (
    <div className="flex flex-col gap-3 pb-24">
      {/* Executive Midnight Sapphire Masthead */}
      <div className="rounded-2xl border border-[#264785] bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] px-4 py-3.5 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(selectedCustomer ? '/call-mode' : '/clients')}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
              title="Back"
            >
              <ArrowLeft className="size-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight flex items-center gap-2">
                  <FileSpreadsheet className="size-4 text-sky-300 shrink-0" />
                  Proforma Invoice Sheet
                </h1>
                <span className="rounded-md bg-white/15 border border-white/20 px-2 py-0.5 text-[11px] font-mono font-bold tabular-nums text-sky-100">
                  {proformaNumber}
                </span>
                {editingId && (
                  <span className="rounded-md bg-sky-500/25 border border-sky-300/40 px-2 py-0.5 text-[10.5px] font-bold text-sky-100">
                    Rev {editingRevisionNo}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                Marg-style rapid entry · Client rate memory · Live margin guardrails (Rate &amp; MRP only)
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
              <option value="Approved">Approved</option>
              <option value="Shared">Shared</option>
              <option value="Converted">Converted</option>
            </select>

            {isSuperAdmin && (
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

            <button
              type="button"
              onClick={() => {
                resetForCustomer(selectedCustomer);
                window.setTimeout(() => addInputRef.current?.focus(), 60);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 px-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="size-3.5" />
              New PI
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white text-slate-900 hover:bg-slate-100 px-3 text-xs font-bold shadow-xs cursor-pointer"
            >
              <History className="size-3.5 text-blue-700" />
              History ({clientProformas.length > 0 ? clientProformas.length : partnerProformas.length})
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
                if (selectedCustomerId) {
                  try {
                    localStorage.removeItem(`${DRAFT_STORAGE_PREFIX}:${user?.id || 'anon'}:${selectedCustomerId}`);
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

      {/* Partner Selector, Compliance & Tax Strip */}
      <div className="rounded-2xl border border-border bg-card shadow-sm">
        <div className="grid grid-cols-1 gap-3 p-3.5 lg:grid-cols-12 lg:items-end">
          {/* Partner Picker */}
          <div ref={customerBoxRef} className="relative lg:col-span-4">
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              Franchise Partner / Client
            </label>
            <button
              type="button"
              onClick={() => setCustomerMenuOpen((v) => !v)}
              className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 text-left text-sm hover:border-blue-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
            >
              <span className="truncate font-semibold text-foreground">
                {selectedCustomer ? selectedCustomer.firmName || selectedCustomer.name : 'Select a Franchise Partner...'}
              </span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            </button>
            {selectedCustomer && (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                <span>{selectedCustomer.personName || 'Proprietor'}</span>
                <span>·</span>
                <span>{[selectedCustomer.district, selectedCustomer.state].filter(Boolean).join(', ') || 'Location unset'}</span>
                {clientRateMemory.size > 0 && (
                  <span className="rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-1.5 py-0 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                    Rate memory active
                  </span>
                )}
              </div>
            )}

            {customerMenuOpen && (
              <div className="absolute left-0 right-0 top-[66px] z-40 rounded-xl border border-border bg-popover shadow-2xl overflow-hidden">
                <div className="border-b border-border p-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      autoFocus
                      type="text"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Search firm, contact, district, phone..."
                      className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto py-1">
                  {filteredCustomers.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-muted-foreground">No matching clients</div>
                  ) : (
                    filteredCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => selectCustomer(c)}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer ${
                          c.id === selectedCustomerId ? 'bg-blue-50/70 dark:bg-blue-950/30 font-semibold' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-foreground">{c.firmName || c.name}</div>
                          <div className="truncate text-[10.5px] text-muted-foreground">
                            {c.personName || 'Proprietor'} · {[c.district, c.state].filter(Boolean).join(', ')}
                          </div>
                        </div>
                        <span className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          {c.tier}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* PI Number */}
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
              Proforma No.
            </label>
            <input
              type="text"
              value={proformaNumber}
              onChange={(e) => setProformaNumber(e.target.value)}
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
          <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-3 lg:justify-end">
            {compliance && (
              <div
                title={compliance.ok ? 'GSTIN, DL 20B & DL 21B verified' : compliance.issues.join(' · ')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                  compliance.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                }`}
              >
                {compliance.ok ? <CheckCircle2 className="size-3.5 shrink-0" /> : <AlertTriangle className="size-3.5 shrink-0" />}
                <span className="truncate max-w-[160px]">
                  {compliance.ok ? 'DL & GST Verified' : compliance.issues[0]}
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

      {/* Keyboard Shortcut + Color Guardrail Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 font-medium text-foreground">
            <Keyboard className="size-3 text-blue-600" />
            <kbd className="font-mono font-bold">Enter</kbd> Next cell
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 font-medium text-foreground">
            <kbd className="font-mono font-bold">F2</kbd> Product Master (Marg)
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 font-medium text-foreground">
            <kbd className="font-mono font-bold">Esc</kbd> Back / Finish &amp; Save
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 font-medium text-foreground">
            <kbd className="font-mono font-bold">End</kbd> / <kbd className="font-mono font-bold">Alt+F</kbd> → Freight
          </span>
          <label className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-0.5 font-medium text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoOpenNextItem}
              onChange={(e) => setAutoOpenNextItem(e.target.checked)}
              className="size-3 accent-blue-600"
            />
            Auto-open Product Master after Disc%
          </label>
          <span className="hidden sm:inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 font-medium text-foreground">
            <kbd className="font-mono font-bold">Ctrl+S</kbd> Save · <kbd className="font-mono font-bold">Ctrl+P</kbd> PDF
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-semibold">
          <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300">
            <span className="inline-block size-2.5 rounded-sm bg-rose-500" /> Loss (&lt; Cost)
          </span>
          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
            <span className="inline-block size-2.5 rounded-sm bg-amber-400" /> Low Margin (&lt;25%)
          </span>
          <span className="inline-flex items-center gap-1 text-orange-700 dark:text-orange-300">
            <span className="inline-block size-2.5 rounded-sm bg-orange-500" /> Cost Revised ↑
          </span>
        </div>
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
                <th className="w-28 px-2 py-2.5 text-right">Rate (₹)</th>
                <th className="w-16 px-2 py-2.5 text-right">Disc %</th>
                <th className="w-16 px-2 py-2.5 text-right">GST %</th>
                <th className="w-24 px-2 py-2.5 text-right">Taxable</th>
                <th className="w-24 px-2 py-2.5 text-right">Total</th>
                {isSuperAdmin && showAdminCostCols && (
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
                const isLoss = ev?.status === 'loss';
                const isLowMargin = ev?.status === 'low_margin';
                const isDuplicate = riskCounts.duplicateKeys.has(
                  row.productId || normProductKey(row.brandName),
                );
                const isAboveMrp = Boolean(row.mrp && row.mrp > 0 && row.appliedRate > row.mrp + 0.01);
                const rateDiffersFromList =
                  row.rateListPrice > 0 && Math.abs(row.appliedRate - row.rateListPrice) > 0.01;

                const rowBg = isLoss
                  ? 'bg-rose-50/95 hover:bg-rose-100/75 dark:bg-rose-950/40 dark:hover:bg-rose-950/55 border-l-4 border-l-rose-600'
                  : isLowMargin
                    ? 'bg-amber-50/95 hover:bg-amber-100/70 dark:bg-amber-950/35 dark:hover:bg-amber-950/50 border-l-4 border-l-amber-500'
                    : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 border-l-4 border-l-transparent';

                return (
                  <tr key={row.rowId} className={`transition-colors ${rowBg}`}>
                    <td className="px-2 py-2 text-center font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                      {idx + 1}
                    </td>

                    <td className="px-2.5 py-2 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-foreground">{row.brandName}</span>
                        {row.schemeLabel && row.schemeLabel !== 'Net' && (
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

                      {/* Smart Guardrail & Rate Memory Badges (100% Trade-Secret Masked for non-Super-Admin) */}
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
                        {ev?.costIncreased && (
                          <span className="inline-flex items-center gap-1 rounded border border-orange-300 dark:border-orange-700 bg-orange-100 dark:bg-orange-950/60 px-1.5 py-0 text-[9.5px] font-bold text-orange-800 dark:text-orange-200">
                            <TrendingUp className="size-2.5" />
                            {isSuperAdmin && showAdminCostCols && ev.previousCost != null && ev.currentCost != null
                              ? `Cost ↑ ${formatINR(ev.previousCost)} → ${formatINR(ev.currentCost)}${ev.costChangePct != null ? ` (+${ev.costChangePct.toFixed(1)}%)` : ''}`
                              : 'Cost Revised — Verify Rate'}
                          </span>
                        )}
                        {isLoss && (
                          <span className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-600 px-1.5 py-0 text-[9.5px] font-bold text-white">
                            <ShieldAlert className="size-2.5" />
                            {isSuperAdmin && showAdminCostCols && ev?.marginPct != null
                              ? `Loss (${ev.marginPct.toFixed(1)}%)`
                              : 'Loss Risk — Below Floor'}
                          </span>
                        )}
                        {!isLoss && isLowMargin && (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-400 bg-amber-400/90 px-1.5 py-0 text-[9.5px] font-bold text-amber-950">
                            <AlertTriangle className="size-2.5" />
                            {isSuperAdmin && showAdminCostCols && ev?.marginPct != null
                              ? `Low Margin (${ev.marginPct.toFixed(1)}%)`
                              : 'Low Margin (<25%)'}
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
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            applyQtySchemeFree(row);
                            freeRefs.current[row.rowId]?.focus();
                            freeRefs.current[row.rowId]?.select();
                          }
                        }}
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
                        onChange={(e) => {
                          setManualFreeRows((prev) => new Set(prev).add(row.rowId));
                          const n = Math.max(0, Math.round(Number(e.target.value) || 0));
                          updateRow(row.rowId, { freeQty: n });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            rateRefs.current[row.rowId]?.focus();
                            rateRefs.current[row.rowId]?.select();
                          }
                        }}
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

                    {/* Editable Rate (₹) */}
                    <td className="px-1.5 py-2 align-top">
                      <input
                        ref={(el) => {
                          rateRefs.current[row.rowId] = el;
                        }}
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.appliedRate === 0 ? '' : String(row.appliedRate)}
                        placeholder="0.00"
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          updateRow(row.rowId, { appliedRate: v });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            discRefs.current[row.rowId]?.focus();
                            discRefs.current[row.rowId]?.select();
                          }
                        }}
                        className={`h-8 w-full rounded-lg border px-2 text-right font-mono text-xs font-bold tabular-nums focus:outline-none focus:ring-2 ${
                          isLoss
                            ? 'border-rose-500 bg-white text-rose-700 focus:ring-rose-500/30 dark:bg-slate-900 dark:text-rose-300'
                            : isLowMargin
                              ? 'border-amber-500 bg-white text-amber-900 focus:ring-amber-500/30 dark:bg-slate-900 dark:text-amber-200'
                              : 'border-border bg-background focus:border-blue-500 focus:ring-blue-500/20'
                        }`}
                      />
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
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(99, Number(e.target.value) || 0));
                          updateRow(row.rowId, { discountPct: v });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const nextRow = items[idx + 1];
                            if (nextRow) {
                              qtyRefs.current[nextRow.rowId]?.focus();
                              qtyRefs.current[nextRow.rowId]?.select();
                            } else if (autoOpenNextItem) {
                              setAddMenuOpen(false);
                              setMargInitialQuery('');
                              setMargModalOpen(true);
                            } else {
                              addInputRef.current?.focus();
                            }
                          }
                        }}
                        className="h-8 w-full rounded-lg border border-border bg-background px-1.5 text-right font-mono text-xs tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                    </td>

                    {/* GST % */}
                    <td className="px-1.5 py-2 align-top">
                      <select
                        value={row.gstPct}
                        onChange={(e) => updateRow(row.rowId, { gstPct: Number(e.target.value) || 0 })}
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

                    {/* Super Admin Only Cost & Margin Column (strictly hidden by default) */}
                    {isSuperAdmin && showAdminCostCols && (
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
                          <span className="text-muted-foreground">No PO cost</span>
                        )}
                      </td>
                    )}

                    <td className="px-1.5 py-2 align-top text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(row.rowId)}
                        title="Remove line"
                        className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {/* Always-present Marg-style Add Product Row */}
              <tr className="bg-slate-50/60 dark:bg-slate-900/30">
                <td className="px-2 py-2.5 text-center text-muted-foreground">
                  <Plus className="size-3.5 mx-auto" />
                </td>
                <td colSpan={isSuperAdmin && showAdminCostCols ? 12 : 11} className="px-2.5 py-2">
                  <div ref={addContainerRef} className="relative flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[260px] max-w-xl">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-blue-600" />
                      <input
                        ref={addInputRef}
                        type="text"
                        value={addSearch}
                        onFocus={() => setAddMenuOpen(true)}
                        onChange={(e) => {
                          setAddSearch(e.target.value);
                          setAddMenuOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setAddMenuOpen(true);
                            setHighlightedIdx((prev) =>
                              Math.min(prev + 1, Math.max(0, filteredProducts.length - 1)),
                            );
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setHighlightedIdx((prev) => Math.max(0, prev - 1));
                          } else if (e.key === 'Escape') {
                            setAddMenuOpen(false);
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            if (!addSearch.trim()) {
                              if (items.length === 0) {
                                setAddMenuOpen(false);
                                setMargInitialQuery('');
                                setMargModalOpen(true);
                              } else {
                                jumpToFreight();
                              }
                              return;
                            }
                            const pick = filteredProducts[highlightedIdx];
                            if (pick) {
                              addProductRow(pick);
                            } else {
                              setAddMenuOpen(false);
                              setMargInitialQuery(addSearch.trim());
                              setMargModalOpen(true);
                            }
                          }
                        }}
                        placeholder="Type brand initials or salt... (Enter adds match · F2 opens Product Master)"
                        className="h-9 w-full rounded-xl border border-blue-300 dark:border-blue-800 bg-background pl-9 pr-3 text-xs font-medium text-foreground shadow-xs placeholder:text-muted-foreground focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25"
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
                                          {costSig?.costIncreased && (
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
                Enter freight to include in Grand Total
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
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      freightGstRef.current?.focus();
                    }
                  }}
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
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      freightNoteRef.current?.focus();
                    }
                  }}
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
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      saveBtnRef.current?.focus();
                    }
                  }}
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
                  <span>Trade Discount</span>
                  <span className="font-mono font-semibold tabular-nums">− {formatINR(totals.discountTotal)}</span>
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

              <div className="mt-2 flex items-center justify-between rounded-xl bg-[#0F1E3D] px-4 py-3 text-white shadow-sm">
                <span className="text-xs font-extrabold uppercase tracking-wider text-sky-200">
                  Grand Total
                </span>
                <span className="font-mono text-2xl font-black tabular-nums">
                  {formatINR(totals.grandTotal)}
                </span>
              </div>

              {/* Risk Warning Rollup */}
              {(riskCounts.lossCount > 0 ||
                riskCounts.lowMarginCount > 0 ||
                riskCounts.costIncreasedCount > 0 ||
                riskCounts.missingQtyCount > 0 ||
                riskCounts.aboveMrpCount > 0) && (
                <div className="mt-2 flex flex-wrap gap-1.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-2.5 text-[10.5px] font-bold">
                  {riskCounts.lossCount > 0 && (
                    <span className="rounded bg-rose-600 px-2 py-0.5 text-white">
                      {riskCounts.lossCount} Loss Row{riskCounts.lossCount > 1 ? 's' : ''}
                    </span>
                  )}
                  {riskCounts.lowMarginCount > 0 && (
                    <span className="rounded bg-amber-400 px-2 py-0.5 text-amber-950">
                      {riskCounts.lowMarginCount} Low Margin (&lt;25%)
                    </span>
                  )}
                  {riskCounts.costIncreasedCount > 0 && (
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

              {compliance && compliance.creditLimit > 0 && compliance.outstanding + totals.grandTotal > compliance.creditLimit && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-2.5 text-[11px] font-medium text-rose-800 dark:text-rose-200">
                  <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>
                    Credit Alert: Outstanding ({formatINR(compliance.outstanding)}) + this PI exceeds limit ({formatINR(compliance.creditLimit)}).
                  </span>
                </div>
              )}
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
            {riskCounts.lossCount > 0 && (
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
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F1E3D] hover:bg-[#1B3A6B] disabled:opacity-60 px-4 text-xs font-bold text-white shadow-sm cursor-pointer"
            >
              <Save className="size-3.5" />
              {isSaving ? 'Saving...' : editingId ? 'Update & Save' : 'Save Proforma'}
            </button>
          </div>
        </div>
      </div>

      {/* History Slide-Over Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
          <div className="flex h-full w-full max-w-md flex-col bg-card text-foreground shadow-2xl border-l border-border">
            <div className="flex items-center justify-between border-b border-border bg-[#0F1E3D] px-4 py-3 text-white">
              <div>
                <h2 className="text-sm font-extrabold">Saved Proforma History</h2>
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
                    ? 'bg-blue-600 text-white'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                This Client ({clientProformas.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryScope('all')}
                className={`flex-1 rounded-lg py-1.5 text-xs font-bold cursor-pointer ${
                  historyScope === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                All Partners ({partnerProformas.length})
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {visibleHistoryList.length === 0 ? (
                <div className="py-12 text-center text-xs text-muted-foreground">
                  No saved partner proformas found yet.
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
      {/* Marg ERP-style Full Product Master Selection Overlay (Rate & MRP only) */}
      <MargProductSelectModal
        isOpen={margModalOpen}
        initialQuery={margInitialQuery}
        products={effectiveCatalog}
        rateResolver={resolveCatalogListRate}
        prevRateLookup={(p) => lookupClientPreviousRate(clientRateMemory, p.id, p.brandName)?.rate ?? null}
        costIncreasedLookup={(p) => Boolean(lookupCostSignal(p.id, p.brandName)?.costIncreased)}
        onSelect={addProductRow}
        onClose={() => {
          setMargModalOpen(false);
          window.setTimeout(() => addInputRef.current?.focus(), 20);
        }}
      />

      {/* Marg ERP-style Esc Finish / Save Prompt */}
      {margSavePromptOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
            <div className="border-b border-border bg-muted/50 px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-foreground">Finish Proforma Bill?</h3>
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
                onClick={() => {
                  setMargSavePromptOpen(false);
                  void handleSave();
                }}
                className="inline-flex h-10 items-center justify-between rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 px-4 text-xs font-bold text-white cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Save className="size-3.5" /> Save Proforma
                </span>
                <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">Enter / S</kbd>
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
                <span>Keep Editing Sheet</span>
                <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px]">Esc</kbd>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerProformaPage;
