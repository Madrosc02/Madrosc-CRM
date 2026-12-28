import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  Save,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { computeDefaultFreeQty, numberToIndianWords } from '../../lib/leadsEngine';
import { openProformaPrintWindow } from '../../lib/proformaPrint';
import { logCrmActivity } from '../../services/activityLogger';
import { getEnterpriseSettings } from '../../lib/workspace';
import { sanitizePharmaText } from '../../lib/textSanitizer';
import { RequestRateApprovalModal } from '../../components/leads/RequestRateApprovalModal';
import { MargProductSelectModal } from '../../components/leads/MargProductSelectModal';
import { useCanonicalProducts } from '../../hooks/useCanonicalProducts';
import type {
  AcquisitionRateApproval,
  Customer,
  Lead,
  LeadProforma,
  PitchCatalogProduct,
  ProformaItem,
  ProformaStatus,
} from '../../types';
import { extractPartnerMeta } from '../../lib/partnerMetadata';
import { searchProductsSmart } from '../../lib/smartProductSearch';

function detectCompanyState(company: ReturnType<typeof getEnterpriseSettings>['company']): string {
  const gstPrefix = String(company.gstin || '').trim().slice(0, 2);
  if (gstPrefix === '04') return 'chandigarh';
  if (gstPrefix === '06') return 'haryana';
  if (gstPrefix === '03') return 'punjab';
  if (gstPrefix === '07') return 'delhi';
  const addr = String(company.officeAddress || '').toLowerCase();
  if (addr.includes('chandigarh')) return 'chandigarh';
  if (addr.includes('panchkula') || addr.includes('ambala')) return 'haryana';
  if (addr.includes('mohali') || addr.includes('ludhiana')) return 'punjab';
  return 'chandigarh';
}

function getApprovedRateOverride(
  product: PitchCatalogProduct,
  rateBasis: 'PTS' | 'PTR',
  approvedRequests: AcquisitionRateApproval[],
): { approvedRate: number | null; approval: AcquisitionRateApproval | null } {
  const brandLower = (product.brandName || '').toLowerCase();
  const matched = approvedRequests.find((req) => {
    if (req.status !== 'Approved') return false;
    const summary = (req.productSummary || '').toLowerCase();
    return Boolean(brandLower) && (summary.includes(brandLower) || brandLower.includes(summary.split('(')[0].trim()));
  });
  if (!matched) return { approvedRate: null, approval: null };

  const stdRate = rateBasis === 'PTS' ? product.pts : product.ptr;
  const priceMatch = matched.requestedOffer.match(/₹\s*([\d,]+(?:\.\d+)?)/);
  if (priceMatch) {
    const parsed = Number(priceMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= stdRate * 1.1) {
      return { approvedRate: parsed, approval: matched };
    }
  }
  const pctMatch = matched.requestedOffer.match(/(\d+(?:\.\d+)?)\s*%\s*(?:off|disc|discount)/i);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    if (Number.isFinite(pct) && pct > 0 && pct < 50) {
      return {
        approvedRate: Number((stdRate * (1 - pct / 100)).toFixed(2)),
        approval: matched,
      };
    }
  }
  return { approvedRate: null, approval: matched };
}

function recalcProformaItem(
  raw: ProformaItem,
  hasApprovedOverride: boolean,
): ProformaItem {
  const qty = Math.max(1, Math.round(Number(raw.qty) || 1));
  const freeQty = Math.max(0, Math.round(Number(raw.freeQty) || 0));
  const standardRate = Math.max(0, Number(raw.standardRate) || 0);
  const appliedRate = Math.max(0, Number(raw.appliedRate) || 0);
  const discountPct = Math.max(0, Math.min(50, Number(raw.discountPct) || 0));
  const gstPct = Math.max(0, Number(raw.gstPct) || 12);

  const taxableAmount = Number((qty * appliedRate * (1 - discountPct / 100)).toFixed(2));
  const gstAmount = Number(((taxableAmount * gstPct) / 100).toFixed(2));
  const lineTotal = Number((taxableAmount + gstAmount).toFixed(2));

  const standardFreeQty = computeDefaultFreeQty(qty, raw.schemeLabel);
  const rateLowered = appliedRate < standardRate - 0.01;
  const extraDiscount = discountPct > 0.01;
  const extraFree = freeQty > standardFreeQty;
  const requiresApproval = !hasApprovedOverride && (rateLowered || extraDiscount || extraFree);

  return {
    ...raw,
    qty,
    freeQty,
    appliedRate,
    discountPct,
    taxableAmount,
    gstAmount,
    lineTotal,
    requiresApproval,
  };
}

function resolveProductRate(
  product: PitchCatalogProduct,
  rateBasis: 'PTS' | 'PTR',
): { rate: number; sourceNote?: string } {
  const pts = Number(product.pts) || 0;
  const ptr = Number(product.ptr) || 0;
  const mrp = Number(product.mrp) || 0;
  if (rateBasis === 'PTS') {
    if (pts > 0) return { rate: pts };
    if (ptr > 0) return { rate: ptr, sourceNote: 'Standard rate applied' };
    if (mrp > 0) return { rate: mrp, sourceNote: 'Fallback MRP (rate unset)' };
    return { rate: 0, sourceNote: 'Rate unset' };
  }
  if (ptr > 0) return { rate: ptr };
  if (pts > 0) return { rate: pts, sourceNote: 'Net rate applied' };
  if (mrp > 0) return { rate: mrp, sourceNote: 'Fallback MRP (rate unset)' };
  return { rate: 0, sourceNote: 'Rate unset' };
}

function buildProformaItemFromProduct(
  product: PitchCatalogProduct,
  rateBasis: 'PTS' | 'PTR',
  approvedRequests: AcquisitionRateApproval[],
  defaultQty = 1,
): ProformaItem {
  const { rate: stdRate, sourceNote } = resolveProductRate(product, rateBasis);
  const { approvedRate, approval } = getApprovedRateOverride(product, rateBasis, approvedRequests);
  const appliedRate = approvedRate ?? stdRate;
  const freeQty = computeDefaultFreeQty(defaultQty, product.schemeLabel || '');
  return recalcProformaItem(
    {
      productId: product.id,
      brandName: sanitizePharmaText(product.brandName),
      composition: sanitizePharmaText(product.composition),
      hsnCode: product.hsnCode || '30049099',
      packing: sanitizePharmaText(product.packing),
      mrp: Number(product.mrp) || 0,
      qty: defaultQty,
      freeQty,
      schemeLabel: product.schemeLabel || 'Net',
      standardRate: stdRate,
      appliedRate,
      discountPct: 0,
      gstPct: product.gstPercentage || 12,
      taxableAmount: 0,
      gstAmount: 0,
      lineTotal: 0,
      requiresApproval: false,
      rateSourceNote: sourceNote,
    },
    Boolean(approval),
  );
}

const STATUS_STYLE: Record<ProformaStatus, string> = {
  Draft: 'border-slate-400/35 bg-slate-100/80 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200',
  'Pending Approval': 'border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300',
  Sent: 'border-sky-500/40 bg-sky-50/80 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300',
  Approved: 'border-emerald-500/40 bg-emerald-50/80 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300',
  Shared: 'border-sky-500/40 bg-sky-50/80 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300',
  Converted: 'border-violet-500/40 bg-violet-50/80 dark:bg-violet-950/35 text-violet-700 dark:text-violet-300',
  Expired: 'border-orange-500/40 bg-orange-50/80 dark:bg-orange-950/35 text-orange-800 dark:text-orange-300',
  Cancelled: 'border-rose-500/40 bg-rose-50/80 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300',
};

const ProformaGeneratorPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { userSettings, isDemoMode, customers } = useApp();
  const { userDisplayName, user } = useAuth();
  const { addToast } = useToast();
  const {
    leads,
    pitchCatalogProducts,
    leadProformas,
    rateApprovals,
    proformaCartByLead,
    clearProformaCart,
    saveLeadProforma,
  } = useLeads();

  const company = useMemo(
    () => ({
      ...getEnterpriseSettings().company,
      ...(userSettings?.enterpriseSettings?.company || {}),
    }),
    [userSettings],
  );
  const companyHomeState = useMemo(() => detectCompanyState(company), [company]);
  const { products: canonicalProducts } = useCanonicalProducts();
  const effectiveCatalog = canonicalProducts.length > 0 ? canonicalProducts : pitchCatalogProducts;
  const actorName = userDisplayName || user?.email?.split('@')[0] || 'Executive';

  // Phase 5A: Marg ERP-style keyboard-first entry state & refs
  const [margModalOpen, setMargModalOpen] = useState(false);
  const [margInitialQuery, setMargInitialQuery] = useState('');
  const [autoOpenNextItem, setAutoOpenNextItem] = useState(true);
  const [freightAmount, setFreightAmount] = useState(0);
  const [freightGstPct, setFreightGstPct] = useState(0);
  const [freightNote, setFreightNote] = useState('');
  const [savedModalProforma, setSavedModalProforma] = useState<LeadProforma | null>(null);
  const downloadPdfBtnRef = useRef<HTMLButtonElement | null>(null);
  const entryItemRef = useRef<HTMLInputElement | null>(null);
  const qtyRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const freeRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const rateRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const discRefs = useRef<Record<number, HTMLInputElement | null>>({});

  const paramLeadId = searchParams.get('leadId') || '';
  const paramCustomerId = searchParams.get('customerId') || '';
  const paramProformaId = searchParams.get('proformaId') || '';

  const isClientMode = Boolean(paramCustomerId);

  const selectedCustomer: Customer | null = useMemo(() => {
    if (!paramCustomerId) return null;
    return customers.find((c) => c.id === paramCustomerId) || null;
  }, [paramCustomerId, customers]);

  const activeLeads = useMemo(
    () => leads.filter((l) => l.stage !== 'Lost'),
    [leads],
  );

  const selectedLead: Lead | null = useMemo(() => {
    if (isClientMode) return null;
    if (paramLeadId) {
      const exact = leads.find((l) => l.id === paramLeadId);
      if (exact) return exact;
    }
    return activeLeads[0] || leads[0] || null;
  }, [isClientMode, paramLeadId, leads, activeLeads]);

  const leadSavedProformas = useMemo(
    () =>
      isClientMode && selectedCustomer
        ? leadProformas.filter((p) => p.customerId === selectedCustomer.id)
        : selectedLead
          ? leadProformas.filter((p) => p.leadId === selectedLead.id)
          : [],
    [leadProformas, selectedLead, isClientMode, selectedCustomer],
  );

  const leadApprovedRequests = useMemo(
    () =>
      selectedLead
        ? rateApprovals.filter((r) => r.leadId === selectedLead.id && r.status === 'Approved')
        : [],
    [rateApprovals, selectedLead],
  );

  // Editable Draft State
  const [editingId, setEditingId] = useState<string>('');
  const [proformaNumber, setProformaNumber] = useState<string>('');
  const [status, setStatus] = useState<ProformaStatus>('Draft');
  const [approvalId, setApprovalId] = useState<string | null>(null);
  const [rateBasis, setRateBasis] = useState<'PTS' | 'PTR'>('PTS');
  const [validityDays, setValidityDays] = useState<number>(7);
  const [paymentTerms, setPaymentTerms] = useState<string>(
    '100% Advance via RTGS / NEFT prior to Chandigarh Dispatch',
  );
  const [notes, setNotes] = useState<string>(
    'Dispatch within 24 hrs via TCI/VRL Cold-Safe Cargo. Free promotional visual aid + LBLs included on opening invoice.',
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

  const [items, setItems] = useState<ProformaItem[]>([]);
  const [skuSearch, setSkuSearch] = useState('');
  const [showSkuDropdown, setShowSkuDropdown] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);

  const nextNumberSuggestion = useMemo(() => {
    const seq = 101 + leadProformas.length;
    return `PI-2026-0${seq}`;
  }, [leadProformas.length]);

  const loadLeadDefaults = (lead: Lead, seedItems?: ProformaItem[]) => {
    setEditingId('');
    setProformaNumber(nextNumberSuggestion);
    setStatus('Draft');
    setApprovalId(null);
    setRateBasis('PTS');
    setValidityDays(7);
    setPaymentTerms('100% Advance via RTGS / NEFT prior to Chandigarh Dispatch');
    setNotes(
      'Dispatch within 24 hrs via VRL/TCI Express from Chandigarh Hub. Promotional Visual Aid + LBLs bundled on 1st Order.',
    );
    setBillToFirm(lead.firmName);
    setBillToContact(lead.contactPerson);
    setBillToPhone(lead.phoneNormalized);
    setBillToAddress([lead.district, lead.state].filter(Boolean).join(', '));
    setBillToDistrict(lead.district || '');
    setBillToState(lead.state || '');
    setBillToGstin(lead.gstin || '');
    setBillToDl20b(lead.dl20bNumber || '');
    setBillToDl21b(lead.dl21bNumber || '');

    if (seedItems && seedItems.length > 0) {
      setItems(seedItems);
    } else {
      const cart = proformaCartByLead[lead.id] || [];
      if (cart.length > 0) {
        setItems(
          cart.map((p) => buildProformaItemFromProduct(p, 'PTS', leadApprovedRequests, 1)),
        );
      } else {
        // PHASE 5C: Start completely blank by default (0 pre-loaded SKUs).
        setItems([]);
      }
    }
    setFreightAmount(0);
    setFreightGstPct(0);
    setFreightNote('');
  };

  const loadExistingProforma = (p: LeadProforma) => {
    setEditingId(p.id);
    setProformaNumber(p.proformaNumber);
    setStatus(p.status);
    setApprovalId(p.approvalId || null);
    setRateBasis(p.rateBasis);
    setValidityDays(p.validityDays || 7);
    setPaymentTerms(p.paymentTerms || '');
    setNotes(p.notes || '');
    setBillToFirm(p.billToFirm);
    setBillToContact(p.billToContact);
    setBillToPhone(p.billToPhone);
    setBillToAddress(p.billToAddress);
    setBillToDistrict(p.billToDistrict);
    setBillToState(p.billToState);
    setBillToGstin(p.billToGstin || '');
    setBillToDl20b(p.billToDl20b || '');
    setBillToDl21b(p.billToDl21b || '');
    setFreightAmount(Number(p.freightAmount) || 0);
    setFreightGstPct(Number(p.freightGstPct) || 0);
    setFreightNote(p.freightNote || '');
    setItems(
      p.items.map((it) => ({
        ...it,
        brandName: sanitizePharmaText(it.brandName),
        composition: sanitizePharmaText(it.composition),
        packing: sanitizePharmaText(it.packing),
      })),
    );
  };

  const loadCustomerDefaults = (cust: Customer) => {
    const meta = extractPartnerMeta(cust);
    setEditingId('');
    setProformaNumber(nextNumberSuggestion);
    setStatus('Draft');
    setApprovalId(null);
    setRateBasis('PTR');
    setValidityDays(7);
    setPaymentTerms('As per agreed franchise credit terms (NEFT / RTGS)');
    setNotes(
      'Dispatch within 24 hrs via VRL/TCI Express from Chandigarh Hub. Promotional visual aids included as per scheme slab.',
    );
    setBillToFirm(cust.firmName || cust.name);
    setBillToContact(cust.personName || 'Proprietor');
    setBillToPhone(cust.contact || cust.phone || '');
    setBillToAddress([meta.city, cust.district, cust.state, meta.pincode].filter(Boolean).join(', '));
    setBillToDistrict(cust.district || '');
    setBillToState(cust.state || '');
    setBillToGstin(meta.gstin || cust.gstin || '');
    setBillToDl20b(meta.dl20bExpiry ? `Valid till ${meta.dl20bExpiry}` : '');
    setBillToDl21b(meta.dl21bExpiry ? `Valid till ${meta.dl21bExpiry}` : '');
    setFreightAmount(0);
    setFreightGstPct(0);
    setFreightNote('');
    // PHASE 5C: Start completely blank by default (0 pre-loaded SKUs).
    setItems([]);
  };

  // Sync on URL change or lead/client selection
  useEffect(() => {
    if (paramProformaId) {
      const existing = leadProformas.find((p) => p.id === paramProformaId);
      if (existing) {
        loadExistingProforma(existing);
        return;
      }
    }
    if (selectedCustomer) {
      loadCustomerDefaults(selectedCustomer);
      return;
    }
    if (selectedLead) {
      loadLeadDefaults(selectedLead);
    }
    window.setTimeout(() => entryItemRef.current?.focus(), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramProformaId, selectedLead?.id, selectedCustomer?.id]);

  // Re-evaluate item rates when rateBasis changes
  const handleRateBasisChange = (basis: 'PTS' | 'PTR') => {
    setRateBasis(basis);
    setItems((prev) =>
      prev.map((item) => {
        const product = pitchCatalogProducts.find((p) => p.id === item.productId);
        if (!product) return item;
        const stdRate = basis === 'PTS' ? product.pts : product.ptr;
        const { approvedRate, approval } = getApprovedRateOverride(
          product,
          basis,
          leadApprovedRequests,
        );
        return recalcProformaItem(
          {
            ...item,
            standardRate: stdRate,
            appliedRate: approvedRate ?? stdRate,
          },
          Boolean(approval),
        );
      }),
    );
  };

  const handleAddProduct = (product: PitchCatalogProduct) => {
    let targetRowIdx = items.length;
    setItems((prev) => {
      const existingIdx = prev.findIndex((it) => it.productId === product.id);
      if (existingIdx >= 0) {
        targetRowIdx = existingIdx;
        return prev.map((it, idx) => {
          if (idx !== existingIdx) return it;
          const nextQty = it.qty + 10;
          const { approval } = getApprovedRateOverride(product, rateBasis, leadApprovedRequests);
          return recalcProformaItem(
            {
              ...it,
              qty: nextQty,
              freeQty: computeDefaultFreeQty(nextQty, it.schemeLabel),
            },
            Boolean(approval),
          );
        });
      }
      targetRowIdx = prev.length;
      return [...prev, buildProformaItemFromProduct(product, rateBasis, leadApprovedRequests, 20)];
    });
    setSkuSearch('');
    setShowSkuDropdown(false);
    setMargModalOpen(false);
    setMargInitialQuery('');
    window.setTimeout(() => {
      const el = qtyRefs.current[targetRowIdx];
      el?.focus();
      el?.select();
    }, 30);
  };

  const updateItemField = (
    idx: number,
    patch: Partial<Pick<ProformaItem, 'qty' | 'freeQty' | 'appliedRate' | 'discountPct'>>,
  ) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const product = pitchCatalogProducts.find((p) => p.id === it.productId);
        const approvalMatch = product
          ? getApprovedRateOverride(product, rateBasis, leadApprovedRequests).approval
          : null;
        const nextQty = patch.qty !== undefined ? patch.qty : it.qty;
        const autoFree =
          patch.qty !== undefined && patch.freeQty === undefined
            ? computeDefaultFreeQty(nextQty, it.schemeLabel)
            : patch.freeQty !== undefined
              ? patch.freeQty
              : it.freeQty;
        return recalcProformaItem(
          {
            ...it,
            ...patch,
            qty: nextQty,
            freeQty: autoFree,
          },
          Boolean(approvalMatch) && patch.discountPct === undefined && patch.freeQty === undefined,
        );
      }),
    );
  };

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  // Totals & GST split calculation
  const totals = useMemo(() => {
    const subtotalAmount = Number(
      items.reduce((s, it) => s + it.qty * it.appliedRate, 0).toFixed(2),
    );
    const freeGoodsValue = Number(
      items.reduce((s, it) => s + it.freeQty * it.standardRate, 0).toFixed(2),
    );
    const taxableAmount = Number(
      items.reduce((s, it) => s + it.taxableAmount, 0).toFixed(2),
    );
    const totalItemGst = Number(items.reduce((s, it) => s + it.gstAmount, 0).toFixed(2));
    const safeFreight = Math.max(0, Number(freightAmount) || 0);
    const safeFreightGstPct = Math.max(0, Number(freightGstPct) || 0);
    const freightGstAmount = Number(((safeFreight * safeFreightGstPct) / 100).toFixed(2));
    const totalGst = Number((totalItemGst + freightGstAmount).toFixed(2));
    const isIntraState = billToState.trim().toLowerCase() === companyHomeState;
    const taxType: 'CGST_SGST' | 'IGST' = isIntraState ? 'CGST_SGST' : 'IGST';
    const cgstAmount = isIntraState ? Number((totalGst / 2).toFixed(2)) : 0;
    const sgstAmount = isIntraState ? Number((totalGst - cgstAmount).toFixed(2)) : 0;
    const igstAmount = isIntraState ? 0 : totalGst;
    const exactGrand = taxableAmount + safeFreight + cgstAmount + sgstAmount + igstAmount;
    const roundedGrand = Math.round(exactGrand);
    const roundOff = Number((roundedGrand - exactGrand).toFixed(2));
    const unapprovedLines = items.filter((it) => it.requiresApproval);

    return {
      subtotalAmount,
      freeGoodsValue,
      taxableAmount,
      freightAmount: safeFreight,
      freightGstPct: safeFreightGstPct,
      freightGstAmount,
      taxType,
      cgstAmount,
      sgstAmount,
      igstAmount,
      roundOff,
      grandTotal: roundedGrand,
      unapprovedCount: unapprovedLines.length,
      unapprovedLines,
    };
  }, [items, billToState, companyHomeState, freightAmount, freightGstPct]);

  const skuCandidates = useMemo(() => {
    const q = skuSearch.trim();
    const list = !q
      ? effectiveCatalog
      : searchProductsSmart(effectiveCatalog, q, { includeManufacturer: false }).map(
          (m) => m.item,
        );
    return list.slice(0, 25);
  }, [effectiveCatalog, skuSearch]);

  const handleMargSaveAndShowModal = async () => {
    setMargModalOpen(false);
    if (items.length === 0) {
      addToast('Add at least 1 SKU before saving.', 'info');
      window.setTimeout(() => entryItemRef.current?.focus(), 20);
      return;
    }
    const saved = await handleSave();
    if (saved) {
      setSavedModalProforma(saved);
      window.setTimeout(() => downloadPdfBtnRef.current?.focus(), 40);
    }
  };

  // Marg ERP-style End / Ctrl+W / Ctrl+S save & download shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'w' || e.key.toLowerCase() === 's')) {
        e.preventDefault();
        void handleMargSaveAndShowModal();
        return;
      }
      if (e.key === 'End') {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag === 'textarea') return;
        e.preventDefault();
        void handleMargSaveAndShowModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const buildProformaPayload = (overrideStatus?: ProformaStatus): LeadProforma => {
    const resolvedStatus: ProformaStatus =
      overrideStatus ||
      (totals.unapprovedCount > 0 && status !== 'Pending Approval'
        ? 'Draft'
        : status);
    return {
      id: editingId || '',
      proformaNumber: proformaNumber || nextNumberSuggestion,
      leadId: isClientMode ? null : selectedLead?.id || null,
      customerId: isClientMode ? selectedCustomer?.id || null : null,
      entityContext: isClientMode ? 'CLIENT' : 'LEAD',
      billToFirm: billToFirm.trim() || selectedCustomer?.firmName || selectedLead?.firmName || 'Prospect Firm',
      billToContact: billToContact.trim() || selectedCustomer?.personName || selectedLead?.contactPerson || 'Proprietor',
      billToPhone: billToPhone.trim() || selectedCustomer?.contact || selectedLead?.phoneNormalized || '',
      billToAddress: billToAddress.trim(),
      billToDistrict: billToDistrict.trim() || selectedCustomer?.district || selectedLead?.district || '',
      billToState: billToState.trim() || selectedCustomer?.state || selectedLead?.state || '',
      billToGstin: billToGstin.trim() || null,
      billToDl20b: billToDl20b.trim() || null,
      billToDl21b: billToDl21b.trim() || null,
      rateBasis,
      items,
      subtotalAmount: totals.subtotalAmount,
      freeGoodsValue: totals.freeGoodsValue,
      taxableAmount: totals.taxableAmount,
      taxType: totals.taxType,
      cgstAmount: totals.cgstAmount,
      sgstAmount: totals.sgstAmount,
      igstAmount: totals.igstAmount,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      freightAmount: totals.freightAmount,
      freightGstPct: totals.freightGstPct,
      freightGstAmount: totals.freightGstAmount,
      freightNote: freightNote.trim() || null,
      validityDays,
      paymentTerms,
      notes,
      status: resolvedStatus,
      approvalId,
      createdBy: actorName,
      isDemo: isDemoMode,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  };

  const handleSave = async (overrideStatus?: ProformaStatus): Promise<LeadProforma | null> => {
    if (!selectedLead && !selectedCustomer) {
      addToast('Select a client or lead before saving a Proforma Invoice.', 'info');
      return null;
    }
    if (items.length === 0) {
      addToast('Add at least one SKU line item to the Proforma Invoice.', 'info');
      return null;
    }
    setIsSaving(true);
    try {
      const saved = await saveLeadProforma(buildProformaPayload(overrideStatus));
      setEditingId(saved.id);
      setProformaNumber(saved.proformaNumber);
      setStatus(saved.status);
      void logCrmActivity({
        workspace: selectedLead ? 'leads_acquisition' : 'partner_crm',
        actionType: 'proforma_generated',
        entityType: 'proforma',
        entityId: selectedLead?.id || saved.id,
        entityName: saved.billToFirm || selectedLead?.firmName || saved.proformaNumber,
        districtState: [saved.billToDistrict, saved.billToState].filter(Boolean).join(', ') || null,
        outcome: saved.status,
        summaryText: `Generated ${saved.proformaNumber} (${saved.items.length} SKUs)`,
        metadata: { amount_inr: Number(saved.grandTotal) || 0 },
      });
      if (selectedLead) clearProformaCart(selectedLead.id);
      addToast(`Saved ${saved.proformaNumber} (${formatINR(saved.grandTotal)})`, 'success');
      return saved;
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to save Proforma Invoice.',
        'error',
      );
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const missingStatutoryFields = useMemo(() => {
    const missing: string[] = [];
    if (!company.gstin?.trim()) missing.push('GSTIN');
    if (!company.dl20bNumber?.trim() || !company.dl21bNumber?.trim()) missing.push('DL 20B/21B');
    if (!company.bankAccountNumber?.trim() || !company.bankIfsc?.trim()) missing.push('Bank A/C & IFSC');
    return missing;
  }, [company]);

  const handlePrintOrPdf = () => {
    if (items.length === 0) {
      addToast('Add at least one SKU before exporting PDF.', 'info');
      return;
    }
    if (!isDemoMode && missingStatutoryFields.length > 0) {
      addToast(
        `Configure company ${missingStatutoryFields.join(', ')} in Settings before sharing live Proformas.`,
        'info',
      );
    }
    const payload = buildProformaPayload();
    const ok = openProformaPrintWindow({
      proforma: payload,
      company,
      isPendingApprovalWatermark: totals.unapprovedCount > 0 || status === 'Pending Approval',
    });
    if (!ok) {
      addToast('Popup blocked by browser. Allow popups to print/download Proforma PDF.', 'info');
    }
  };

  const handleOpenApprovalRequest = async () => {
    if (!selectedLead) return;
    if (!editingId && items.length > 0) {
      await handleSave('Pending Approval');
    }
    setApprovalModalOpen(true);
  };

  const defaultRequestSummary = useMemo(() => {
    if (totals.unapprovedLines.length === 0) {
      return items[0] ? `${items[0].brandName} (${items[0].packing})` : 'Opening Order Proforma';
    }
    return totals.unapprovedLines
      .slice(0, 2)
      .map((l) => `${l.brandName} @ ${formatINR(l.appliedRate)}`)
      .join(' + ');
  }, [totals.unapprovedLines, items]);

  return (
    <div className="space-y-4 pb-8">
      {/* Live Statutory/Bank Completeness Warning (Non-Blocking) */}
      {!isDemoMode && missingStatutoryFields.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>Configure company GSTIN / Bank details in Settings</strong> before sharing live Proformas (missing:{' '}
              {missingStatutoryFields.join(', ')}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="shrink-0 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 px-3 py-1 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/60 cursor-pointer"
          >
            Open Settings →
          </button>
        </div>
      )}

      {/* Top Action Bar */}
      <div className="card-base p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              navigate(
                isClientMode && selectedCustomer
                  ? `/call-mode?customerId=${selectedCustomer.id}`
                  : selectedLead
                    ? `/leads/call-mode?leadId=${selectedLead.id}`
                    : '/leads/call-mode',
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            Back to Call Mode
          </button>

          {isClientMode ? (
            <select
              value={selectedCustomer?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setEditingId('');
                setSearchParams(nextId ? { customerId: nextId } : {});
              }}
              className="rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-semibold text-foreground"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  Partner: {c.firmName || c.name} — {c.district || c.state}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={selectedLead?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setEditingId('');
                setSearchParams(nextId ? { leadId: nextId } : {});
              }}
            className="rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-semibold text-foreground max-w-[230px]"
          >
            {leads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.firmName} ({l.district})
              </option>
            ))}
          </select>
          )}

          <select
            value={editingId || 'NEW'}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'NEW' && selectedLead) {
                setSearchParams({ leadId: selectedLead.id });
                loadLeadDefaults(selectedLead);
              } else {
                const found = leadSavedProformas.find((p) => p.id === val);
                if (found) loadExistingProforma(found);
              }
            }}
            className="rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-semibold text-foreground"
          >
            <option value="NEW">+ New Proforma ({nextNumberSuggestion})</option>
            {leadSavedProformas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.proformaNumber} · {formatINR(p.grandTotal)} ({p.status})
              </option>
            ))}
          </select>

          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${STATUS_STYLE[status]}`}
          >
            {status}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer disabled:opacity-50"
          >
            <Save className="size-3.5" />
            {isSaving ? 'Saving...' : 'Save Draft'}
          </button>

          <button
            type="button"
            onClick={() => void handleOpenApprovalRequest()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/40 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 cursor-pointer"
          >
            <Send className="size-3.5" />
            Request Approval
          </button>

          <button
            type="button"
            onClick={handlePrintOrPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            <Download className="size-3.5" />
            Download PDF
          </button>

          <button
            type="button"
            onClick={handlePrintOrPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <Printer className="size-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* Approval Watermark Guardrail Banner */}
      {totals.unapprovedCount > 0 && status !== 'Approved' && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-50/85 dark:bg-amber-950/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs">
              <p className="font-bold text-amber-900 dark:text-amber-200">
                {totals.unapprovedCount} line(s) exceed standard company rates or scheme slabs — PDF exports with &quot;DRAFT — PENDING APPROVAL&quot; watermark.
              </p>
              <p className="text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                Submit for Team Lead or Management sign-off to unlock the clean &quot;APPROVED PROFORMA&quot; export.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleOpenApprovalRequest()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer shrink-0"
          >
            <Send className="size-3.5" />
            Submit for Approval
          </button>
        </div>
      )}

      {status === 'Approved' && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-50/80 dark:bg-emerald-950/30 px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="size-4 shrink-0" />
          Special rates &amp; scheme terms approved — exports cleanly with &quot;APPROVED PROFORMA&quot; watermark.
        </div>
      )}

      {/* A4 Branded Invoice Canvas */}
      <div className="card-base overflow-hidden">
        {/* Letterhead & Metadata Header */}
        <div className="border-b border-border bg-gradient-to-r from-[#0f172a] via-[#172554] to-[#0f172a] text-white p-5 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-3">
                {company.logoDataUrl ? (
                  <img
                    src={company.logoDataUrl}
                    alt={company.legalCompanyName}
                    className="h-11 w-11 rounded-lg object-contain bg-white p-1"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 border border-white/20 text-lg font-black">
                    M
                  </div>
                )}
                <div>
                  <h1 className="text-lg font-extrabold tracking-tight">{company.legalCompanyName}</h1>
                  <p className="text-xs text-slate-300">{company.officeAddress}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-300 pt-1">
                <span>
                  <strong className="text-white">GSTIN:</strong> {company.gstin}
                </span>
                <span>
                  <strong className="text-white">DL 20B:</strong> {company.dl20bNumber}
                </span>
                <span>
                  <strong className="text-white">DL 21B:</strong> {company.dl21bNumber}
                </span>
                <span>
                  <strong className="text-white">Bank:</strong> {company.bankName} · A/C {company.bankAccountNumber} ({company.bankIfsc})
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-xs space-y-1.5 min-w-[260px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-200">
                  Proforma No.
                </span>
                <input
                  type="text"
                  value={proformaNumber}
                  onChange={(e) => setProformaNumber(e.target.value)}
                  className="w-32 rounded border border-white/20 bg-slate-900/60 px-2 py-0.5 text-right font-mono font-bold text-white"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-200">
                  Billing Basis
                </span>
                <span className="rounded-md border border-white/20 bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-white">
                  Franchise Rate &amp; MRP
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-200">
                  Validity (Days)
                </span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={validityDays}
                  onChange={(e) => setValidityDays(Math.max(1, Number(e.target.value) || 7))}
                  className="w-20 rounded border border-white/20 bg-slate-900/60 px-2 py-0.5 text-right font-mono font-bold text-white"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-sky-200">Tax Regime</span>
                <span className="font-bold text-emerald-300">
                  {totals.taxType === 'CGST_SGST' ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Editable Bill To Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-5 border-b border-border bg-muted/20">
          <div className="rounded-xl border border-border bg-card p-4 space-y-2.5">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Bill To (Franchise Partner)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="sm:col-span-2">
                <label className="text-[10px] font-semibold text-muted-foreground">Firm Name</label>
                <input
                  type="text"
                  value={billToFirm}
                  onChange={(e) => setBillToFirm(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-semibold text-foreground"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground">Contact Person</label>
                <input
                  type="text"
                  value={billToContact}
                  onChange={(e) => setBillToContact(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground">Phone</label>
                <input
                  type="text"
                  value={billToPhone}
                  onChange={(e) => setBillToPhone(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-foreground"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground">District</label>
                <input
                  type="text"
                  value={billToDistrict}
                  onChange={(e) => setBillToDistrict(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground">
                  Place of Supply (State)
                </label>
                <input
                  type="text"
                  value={billToState}
                  onChange={(e) => setBillToState(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 space-y-2.5">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Regulatory IDs &amp; Payment Terms
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground">GSTIN</label>
                <input
                  type="text"
                  value={billToGstin}
                  onChange={(e) => setBillToGstin(e.target.value)}
                  placeholder="Optional / Pending"
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-foreground"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground">DL Form 20B</label>
                <input
                  type="text"
                  value={billToDl20b}
                  onChange={(e) => setBillToDl20b(e.target.value)}
                  placeholder="Wholesale 20B"
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-foreground"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground">DL Form 21B</label>
                <input
                  type="text"
                  value={billToDl21b}
                  onChange={(e) => setBillToDl21b(e.target.value)}
                  placeholder="Biological 21B"
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-foreground"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="text-[10px] font-semibold text-muted-foreground">Payment Terms</label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Add Product Picker */}
        <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="size-4 text-primary" />
            <h2 className="text-sm font-bold text-foreground">
              Proforma Line Items ({items.length} SKUs)
            </h2>
            <label className="ml-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoOpenNextItem}
                onChange={(e) => setAutoOpenNextItem(e.target.checked)}
                className="rounded border-input text-primary"
              />
              Auto-open next item
            </label>
          </div>

          <div className="relative w-full sm:w-96">
            <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={skuSearch}
              onFocus={() => setShowSkuDropdown(true)}
              onChange={(e) => {
                setSkuSearch(e.target.value);
                setShowSkuDropdown(true);
              }}
              placeholder="Smart search: Brand, Salt, 'pain killer', 'zyme syp', or Segment..."
              className="w-full rounded-lg border border-input bg-background pl-8 pr-3 py-1.5 text-xs text-foreground"
            />
            {showSkuDropdown && skuCandidates.length > 0 && (
              <div className="absolute right-0 left-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-card shadow-xl divide-y divide-border">
                {skuCandidates.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleAddProduct(p)}
                    className="w-full px-3 py-2 text-left hover:bg-muted/70 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">{p.brandName}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {p.composition} · {p.packing}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-mono font-bold text-primary">
                        Rate {formatINR(Number(p.ptr) > 0 ? p.ptr : Number(p.pts) > 0 ? p.pts : p.mrp)}
                      </p>
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                        MRP {formatINR(p.mrp)} · {p.schemeLabel || 'Std'} · + Add
                      </p>
                    </div>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowSkuDropdown(false)}
                  className="w-full py-1.5 text-[11px] font-semibold text-muted-foreground hover:bg-muted text-center cursor-pointer"
                >
                  Close Picker
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Interactive Line Items Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 text-muted-foreground border-b border-border">
              <tr>
                <th className="px-3 py-2.5 text-left font-bold">Item &amp; Salt</th>
                <th className="px-2.5 py-2.5 text-left font-bold">HSN</th>
                <th className="px-2.5 py-2.5 text-left font-bold">Pack</th>
                <th className="px-2 py-2.5 text-right font-bold">Qty</th>
                <th className="px-2.5 py-2.5 text-right font-bold">Free Qty</th>
                <th className="px-2.5 py-2.5 text-right font-bold">MRP (₹)</th>
                <th className="px-2.5 py-2.5 text-right font-bold">Std Rate</th>
                <th className="px-2.5 py-2.5 text-right font-bold">Rate (₹)</th>
                <th className="px-2.5 py-2.5 text-right font-bold">Disc %</th>
                <th className="px-2.5 py-2.5 text-right font-bold">GST %</th>
                <th className="px-2.5 py-2.5 text-right font-bold">Taxable ₹</th>
                <th className="px-3 py-2.5 text-right font-bold">Total ₹</th>
                <th className="px-2 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-8 text-center text-muted-foreground">
                    Press <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">Enter</kbd> in the Marg Fast-Entry bar below to add your first product.
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => {
                  const prod = pitchCatalogProducts.find((p) => p.id === item.productId);
                  const hasApproved = prod
                    ? Boolean(
                        getApprovedRateOverride(prod, rateBasis, leadApprovedRequests).approval,
                      )
                    : false;
                  return (
                    <tr
                      key={`${item.productId}-${idx}`}
                      className={
                        item.requiresApproval
                          ? 'bg-amber-50/45 dark:bg-amber-950/15'
                          : 'hover:bg-muted/25'
                      }
                    >
                      <td className="px-3 py-2.5 min-w-[210px]">
                        <p className="font-bold text-foreground">{sanitizePharmaText(item.brandName)}</p>
                        <p className="text-[11px] text-muted-foreground">{sanitizePharmaText(item.composition)}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold">
                            Scheme: {item.schemeLabel}
                          </span>
                          {item.rateSourceNote && (
                            <span className="inline-flex rounded border border-sky-500/35 bg-sky-50/80 dark:bg-sky-950/35 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                              {item.rateSourceNote}
                            </span>
                          )}
                          {hasApproved && !item.requiresApproval && (
                            <span className="inline-flex items-center gap-0.5 rounded border border-emerald-500/35 bg-emerald-50/80 dark:bg-emerald-950/35 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="size-2.5" />
                              Approved Rate
                            </span>
                          )}
                          {item.requiresApproval && (
                            <span className="inline-flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-100/80 dark:bg-amber-950/45 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                              Needs Approval
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 font-mono text-[11px] text-muted-foreground">
                        {item.hsnCode}
                      </td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap text-muted-foreground">
                        {item.packing}
                      </td>
                      <td className="px-2.5 py-2.5 text-right">
                        <input
                          ref={(el) => {
                            qtyRefs.current[idx] = el;
                          }}
                          type="number"
                          min={1}
                          value={item.qty}
                          onChange={(e) => {
                            const nextQty = Math.max(1, Number(e.target.value) || 1);
                            updateItemField(idx, {
                              qty: nextQty,
                              freeQty: computeDefaultFreeQty(nextQty, item.schemeLabel),
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              updateItemField(idx, {
                                freeQty: computeDefaultFreeQty(item.qty, item.schemeLabel),
                              });
                              window.setTimeout(() => {
                                freeRefs.current[idx]?.focus();
                                freeRefs.current[idx]?.select();
                              }, 10);
                            }
                          }}
                          className="w-16 rounded border border-input bg-background px-1.5 py-1 text-right font-mono font-semibold focus:border-primary focus:ring-1 focus:ring-primary/40"
                        />
                      </td>
                      <td className="px-2.5 py-2.5 text-right">
                        <input
                          ref={(el) => {
                            freeRefs.current[idx] = el;
                          }}
                          type="number"
                          min={0}
                          value={item.freeQty}
                          onChange={(e) =>
                            updateItemField(idx, {
                              freeQty: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              rateRefs.current[idx]?.focus();
                              rateRefs.current[idx]?.select();
                            }
                          }}
                          className="w-14 rounded border border-input bg-background px-1.5 py-1 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-300 focus:border-primary focus:ring-1 focus:ring-primary/40"
                        />
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono text-muted-foreground">
                        {item.mrp && item.mrp > 0 ? formatINR(item.mrp) : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono text-muted-foreground">
                        {formatINR(item.standardRate)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right">
                        <input
                          ref={(el) => {
                            rateRefs.current[idx] = el;
                          }}
                          type="number"
                          step="0.5"
                          min={0}
                          value={item.appliedRate}
                          onChange={(e) =>
                            updateItemField(idx, {
                              appliedRate: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              discRefs.current[idx]?.focus();
                              discRefs.current[idx]?.select();
                            }
                          }}
                          className="w-20 rounded border border-input bg-background px-1.5 py-1 text-right font-mono font-bold text-foreground focus:border-primary focus:ring-1 focus:ring-primary/40"
                        />
                      </td>
                      <td className="px-2.5 py-2.5 text-right">
                        <input
                          ref={(el) => {
                            discRefs.current[idx] = el;
                          }}
                          type="number"
                          step="0.5"
                          min={0}
                          max={40}
                          value={item.discountPct}
                          onChange={(e) =>
                            updateItemField(idx, {
                              discountPct: Math.max(0, Math.min(40, Number(e.target.value) || 0)),
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (autoOpenNextItem) {
                                setMargInitialQuery('');
                                setMargModalOpen(true);
                              } else {
                                entryItemRef.current?.focus();
                              }
                            }
                          }}
                          className="w-14 rounded border border-input bg-background px-1.5 py-1 text-right font-mono focus:border-primary focus:ring-1 focus:ring-primary/40"
                        />
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">{item.gstPct}%</td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {formatINR(item.taxableAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-foreground">
                        {formatINR(item.lineTotal)}
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          title="Remove SKU"
                          className="rounded p-1 text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
              {/* Permanent Active Marg Fast-Entry Row */}
              <tr className="bg-primary/5 dark:bg-primary/10 border-t-2 border-primary/30">
                <td colSpan={13} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-primary px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary-foreground">
                      Marg Fast-Entry
                    </span>
                    <input
                      ref={entryItemRef}
                      type="text"
                      value=""
                      readOnly={false}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.trim()) {
                          setMargInitialQuery(val);
                          setMargModalOpen(true);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setMargInitialQuery('');
                          setMargModalOpen(true);
                        }
                      }}
                      onClick={() => {
                        setMargInitialQuery('');
                        setMargModalOpen(true);
                      }}
                      placeholder="Press Enter or type initials to pick SKU (opens Product Master)..."
                      className="flex-1 min-w-[260px] rounded-lg border-2 border-primary/50 bg-background px-3 py-1.5 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
                    />
                    <span className="hidden md:inline font-mono text-[10px] text-muted-foreground">
                      Enter Pick · ↑↓ Move · Ctrl+W Save
                    </span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Shortcut Legend Bar */}
        <div className="px-4 py-2 border-t border-border bg-muted/30 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>
            Showing <strong className="text-foreground">{effectiveCatalog.length}</strong> live canonical SKUs from Products master (exact Rate &amp; MRP).
          </span>
          <span className="font-mono">
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5">Enter</kbd> Next Field / Open Item ·{' '}
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5">Esc</kbd> Close Picker ·{' '}
            <kbd className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-bold text-primary">End / Ctrl+W</kbd> Save &amp; Download PDF
          </span>
        </div>

        <MargProductSelectModal
          isOpen={margModalOpen}
          initialQuery={margInitialQuery}
          products={effectiveCatalog}
          rateBasis={rateBasis}
          onSelect={handleAddProduct}
          onClose={() => {
            setMargModalOpen(false);
            window.setTimeout(() => entryItemRef.current?.focus(), 10);
          }}
        />

        {/* Bottom Notes & GST Totals Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 p-5 border-t border-border bg-muted/15">
          <div className="lg:col-span-7 space-y-3">
            <div className="rounded-xl border border-dashed border-border bg-card p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Amount in Words
              </p>
              <p className="mt-1 text-sm font-bold text-foreground">
                {numberToIndianWords(totals.grandTotal)}
              </p>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Franchise &amp; Dispatch Notes
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-border bg-card p-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Gross Subtotal</span>
              <span className="font-mono font-semibold">{formatINR(totals.subtotalAmount)}</span>
            </div>
            <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
              <span>Est. Free-Goods Scheme Value</span>
              <span className="font-mono font-bold">{formatINR(totals.freeGoodsValue)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Taxable Total</span>
              <span className="font-mono font-semibold">{formatINR(totals.taxableAmount)}</span>
            </div>

            {/* Phase 5C: Freight / Forwarding Charges */}
            <div className="rounded-lg border border-border bg-muted/30 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground text-[11px]">
                  Freight / Forwarding (₹)
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={freightAmount}
                    onChange={(e) => setFreightAmount(Math.max(0, Number(e.target.value) || 0))}
                    className="w-20 rounded border border-input bg-background px-2 py-1 text-right font-mono text-xs"
                  />
                  <select
                    title="GST on freight when billed extra"
                    value={freightGstPct}
                    onChange={(e) => setFreightGstPct(Number(e.target.value) || 0)}
                    className="rounded border border-input bg-background px-1.5 py-1 text-[11px] font-semibold"
                  >
                    <option value={0}>0% GST</option>
                    <option value={5}>5% GST</option>
                    <option value={12}>12% GST</option>
                    <option value={18}>18% GST</option>
                  </select>
                </div>
              </div>
              <input
                type="text"
                value={freightNote}
                onChange={(e) => setFreightNote(e.target.value)}
                placeholder="Note (e.g. Paid by Madrosc / To-Pay / Courier)"
                className="w-full rounded border border-input bg-background px-2 py-1 text-[11px]"
              />
            </div>

            {totals.taxType === 'CGST_SGST' ? (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">CGST</span>
                  <span className="font-mono">{formatINR(totals.cgstAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">SGST</span>
                  <span className="font-mono">{formatINR(totals.sgstAmount)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between">
                <span className="text-muted-foreground">IGST (Inter-State)</span>
                <span className="font-mono">{formatINR(totals.igstAmount)}</span>
              </div>
            )}

            <div className="flex justify-between">
              <span className="text-muted-foreground">Round Off</span>
              <span className="font-mono">
                {totals.roundOff >= 0 ? '+' : ''}
                {totals.roundOff.toFixed(2)}
              </span>
            </div>

            <div className="border-t border-border pt-2.5 mt-2 flex items-center justify-between">
              <span className="text-sm font-extrabold text-foreground">Grand Total</span>
              <span className="text-xl font-extrabold font-mono text-primary">
                {formatINR(totals.grandTotal)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {savedModalProforma && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-4"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setSavedModalProforma(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-6" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-foreground">
                  Proforma Saved Successfully
                </h3>
                <p className="text-xs text-muted-foreground font-mono">
                  {savedModalProforma.proformaNumber} · {formatINR(savedModalProforma.grandTotal)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                ref={downloadPdfBtnRef}
                type="button"
                onClick={() => {
                  openProformaPrintWindow({
                    proforma: savedModalProforma,
                    company,
                    isPendingApprovalWatermark:
                      savedModalProforma.status === 'Pending Approval' ||
                      savedModalProforma.items.some((it) => it.requiresApproval),
                  });
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-sm font-bold text-primary-foreground hover:bg-primary-hover shadow-sm cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <Download className="size-4" />
                Download PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  openProformaPrintWindow({
                    proforma: savedModalProforma,
                    company,
                    isPendingApprovalWatermark:
                      savedModalProforma.status === 'Pending Approval' ||
                      savedModalProforma.items.some((it) => it.requiresApproval),
                  });
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background py-2.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
              >
                <Printer className="size-4" />
                Print Proforma
              </button>
              <button
                type="button"
                onClick={() => setSavedModalProforma(null)}
                className="rounded-xl py-2 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 cursor-pointer"
              >
                Continue Editing / Close (Esc)
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedLead && (
        <RequestRateApprovalModal
          isOpen={approvalModalOpen}
          onClose={() => setApprovalModalOpen(false)}
          lead={selectedLead}
          proformaId={editingId || null}
          initialProductSummary={defaultRequestSummary}
          initialOrderValue={totals.grandTotal || selectedLead.expectedFirstOrderValue}
          onSubmitted={() => setStatus('Pending Approval')}
        />
      )}
    </div>
  );
};

export default ProformaGeneratorPage;
