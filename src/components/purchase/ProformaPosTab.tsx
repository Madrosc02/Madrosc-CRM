import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  History,
  Mail,
  PackageSearch,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Repeat,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { PharmaSearchCombobox, type PharmaSearchOption } from '../common/PharmaSearchCombobox';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { getEnterpriseSettings } from '../../lib/workspace';
import { numberToIndianWords } from '../../lib/leadsEngine';
import { useCanonicalProducts } from '../../hooks/useCanonicalProducts';
import { useApp } from '../../contexts/AppContext';
import { computePurchaseStockRunway } from '../../lib/workingCapitalEngine';
import { fetchLostOrderEvents, type LostOrderEventRow } from '../../services/workingCapitalApi';
import {
  buildPoWhatsAppSummary,
  openPurchaseOrderPrintWindow,
} from '../../lib/purchaseOrderPrint';
import type {
  CompanySnapshot,
  Manufacturer,
  ManufacturerApprovalWithVendor,
  ManufacturerSnapshot,
  PurchaseGstMode,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseOrderStageLog,
  PurchaseOrderType,
  PurchaseRegulatoryScope,
  StagedPoItem,
} from '../../types/purchase';
import {
  addDaysToIsoDate,
  buildLocalPoNumber,
  findLastPoUnitRate,
  getExpiryStatus,
  GST_SLABS,
  isPoClosed,
  isPoDelivered,
  isPoOverdue,
  isQuoteStale,
  matchesInitialsQuery,
  normalizeComposition,
  PO_PRODUCTION_STAGES,
  PO_REGULATORY_SCOPES,
} from '../../utils/purchaseNormalization';

type PoSubView = 'builder' | 'tracker' | 'reorder';

interface ProformaPosTabProps {
  manufacturers: Manufacturer[];
  approvals: ManufacturerApprovalWithVendor[];
  purchaseOrders: PurchaseOrder[];
  poSchemaMissing: boolean;
  stagedItems: StagedPoItem[];
  onClearStagedForManufacturer: (manufacturerId: string) => void;
  onRefreshOrders: () => void;
  requestedSubView?: PoSubView | null;
  onSubViewConsumed?: () => void;
  initialManufacturerId?: string | null;
  initialEditPo?: PurchaseOrder | null;
  initialRepeatPo?: PurchaseOrder | null;
}

function emptyLineItem(lineNo: number): PurchaseOrderItem {
  return {
    line_no: lineNo,
    brand_name: '',
    composition: '',
    dosage_form: 'Tablet',
    packing: '10x10 Alu-Alu',
    hsn_code: '3004',
    batch_qty: 500,
    qty_unit: 'Strips / Units',
    unit_rate: 0,
    gst_percent: 5,
    taxable_amount: 0,
    tax_amount: 0,
    line_total: 0,
    mrp_printed: null,
    packaging_notes: '',
  };
}

function computeLineItem(item: PurchaseOrderItem, lineNo: number): PurchaseOrderItem {
  const qty = Math.max(0, Number(item.batch_qty) || 0);
  const rate = Math.max(0, Number(item.unit_rate) || 0);
  const gst = Math.max(0, Number(item.gst_percent) || 0);
  const taxable = Number((qty * rate).toFixed(2));
  const tax = Number(((taxable * gst) / 100).toFixed(2));
  const total = Number((taxable + tax).toFixed(2));
  return {
    ...item,
    line_no: lineNo,
    batch_qty: qty,
    unit_rate: rate,
    gst_percent: gst,
    taxable_amount: taxable,
    tax_amount: tax,
    line_total: total,
  };
}

function buildCompanySnapshot(): CompanySnapshot {
  const co = getEnterpriseSettings().company;
  return {
    legalCompanyName: co.legalCompanyName || 'MADROSC PHARMA',
    officeAddress: co.officeAddress || 'Chandigarh, India',
    officialPhone: co.officialPhone || '',
    officialEmail: co.officialEmail || 'info@madrosc.com',
    gstin: co.gstin || '',
    dl20bNumber: co.dl20bNumber || '',
    dl21bNumber: co.dl21bNumber || '',
    fssaiNumber: co.fssaiNumber || '',
    bankName: co.bankName || '',
    bankAccountNumber: co.bankAccountNumber || '',
    bankIfsc: co.bankIfsc || '',
    upiId: co.upiId || '',
    logoDataUrl: co.logoDataUrl || '',
  };
}

function buildManufacturerSnapshot(m: Manufacturer): ManufacturerSnapshot {
  return {
    id: m.id,
    manufacturer_name: m.manufacturer_name,
    plant_address: m.plant_address,
    office_address: m.office_address,
    city: m.city,
    state: m.state,
    state_code: m.state_code,
    gstin: m.gstin,
    mfg_license_no: m.mfg_license_no,
    fssai_license_no: m.fssai_license_no,
    contact_person: m.contact_person,
    phone: m.phone,
    email: m.email,
    schedule_m_status: m.schedule_m_status,
  };
}

export const ProformaPosTab: React.FC<ProformaPosTabProps> = ({
  manufacturers,
  approvals,
  purchaseOrders,
  poSchemaMissing,
  stagedItems,
  onClearStagedForManufacturer,
  onRefreshOrders,
  requestedSubView,
  onSubViewConsumed,
  initialManufacturerId,
  initialEditPo,
  initialRepeatPo,
}) => {
  const { user, enterpriseRole } = useAuth();
  const { addToast } = useToast();
  const { invoices: appInvoices, sales: appSales, isDemoMode } = useApp();
  const { products: canonicalProducts, loading: loadingProducts } = useCanonicalProducts();
  const [lostOrderEvents, setLostOrderEvents] = useState<LostOrderEventRow[]>([]);
  useEffect(() => {
    let active = true;
    void fetchLostOrderEvents(isDemoMode).then((rows) => {
      if (active) setLostOrderEvents(rows);
    });
    return () => {
      active = false;
    };
  }, [isDemoMode]);
  const isSuperAdmin =
    enterpriseRole === 'super_admin' ||
    String(user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com';

  const [subView, setSubView] = useState<PoSubView>('tracker');

  // --- Builder state ---
  const [editingPoId, setEditingPoId] = useState<string | null>(null);
  const [editingRevisionNo, setEditingRevisionNo] = useState<number>(1);
  const [poNumber, setPoNumber] = useState('');
  const [poDate, setPoDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manufacturerId, setManufacturerId] = useState('');
  const [orderType, setOrderType] = useState<PurchaseOrderType>('Repeat Order');
  const [regulatoryScope, setRegulatoryScope] = useState<PurchaseRegulatoryScope>('Drug / Pharma');
  const [gstMode, setGstMode] = useState<PurchaseGstMode>('IGST');
  const [mailConfirmed, setMailConfirmed] = useState(false);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [freightCharges, setFreightCharges] = useState('0');
  const [freightGstPercent, setFreightGstPercent] = useState('5');
  const [paymentTerms, setPaymentTerms] = useState('30% Advance, 70% Against Dispatch / Bilty');
  const [deliveryTerms, setDeliveryTerms] = useState('Ex-Factory / Dispatch via approved transporter with LR/Bilty & COA');
  const [artworkCylinderNotes, setArtworkCylinderNotes] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [complianceOverride, setComplianceOverride] = useState(false);
  const [items, setItems] = useState<PurchaseOrderItem[]>([emptyLineItem(1)]);
  const [savingPo, setSavingPo] = useState(false);
  const [loadedFromStagingMfgId, setLoadedFromStagingMfgId] = useState<string | null>(null);

  // Pickers inside builder
  const [approvalSearch, setApprovalSearch] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [stagedGroupPickerOpen, setStagedGroupPickerOpen] = useState(false);

  // --- Tracker state ---
  const [trackerSearch, setTrackerSearch] = useState('');
  const [filterMfg, setFilterMfg] = useState('');
  const [filterOrderType, setFilterOrderType] = useState('');
  const [filterStage, setFilterStage] = useState('');
  const [filterMail, setFilterMail] = useState('');
  const [filterOverdueOnly, setFilterOverdueOnly] = useState(false);
  const [showDeletedPos, setShowDeletedPos] = useState(false);
  const [deleteTargetPo, setDeleteTargetPo] = useState<PurchaseOrder | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletingPo, setDeletingPo] = useState(false);
  const [purgeTargetPo, setPurgeTargetPo] = useState<PurchaseOrder | null>(null);
  const [timelinePo, setTimelinePo] = useState<PurchaseOrder | null>(null);
  const [timelineLogs, setTimelineLogs] = useState<PurchaseOrderStageLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  useEffect(() => {
    if (requestedSubView) {
      setSubView(requestedSubView);
      onSubViewConsumed?.();
    }
  }, [requestedSubView, onSubViewConsumed]);

  useEffect(() => {
    if (initialManufacturerId && !initialEditPo && !initialRepeatPo) {
      setManufacturerId(initialManufacturerId);
      setSubView('builder');
    }
  }, [initialManufacturerId, initialEditPo, initialRepeatPo]);

  useEffect(() => {
    if (initialEditPo) {
      handleEditExistingPo(initialEditPo);
    } else if (initialRepeatPo) {
      handleReorderAsRepeat(initialRepeatPo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEditPo?.id, initialRepeatPo?.id]);

  const selectedManufacturer = useMemo(
    () => manufacturers.find((m) => m.id === manufacturerId) || null,
    [manufacturers, manufacturerId],
  );

  // Auto-calculate GST Mode, Expected Delivery, Payment Terms when manufacturer / orderType / poDate changes
  useEffect(() => {
    if (!selectedManufacturer || editingPoId) return;
    setGstMode(selectedManufacturer.state_code === '04' ? 'CGST_SGST' : 'IGST');
    if (selectedManufacturer.payment_terms) {
      setPaymentTerms(selectedManufacturer.payment_terms);
    }
    const leadDays =
      orderType === 'New Order'
        ? selectedManufacturer.lead_time_new_days ?? 45
        : selectedManufacturer.lead_time_repeat_days ?? 25;
    setExpectedDeliveryDate(addDaysToIsoDate(poDate, leadDays));
    setComplianceOverride(false);
  }, [selectedManufacturer, orderType, poDate, editingPoId]);

  const complianceAlert = useMemo(() => {
    if (!selectedManufacturer) return null;
    const isBlocked = selectedManufacturer.schedule_m_status === 'High Risk - PO Blocked';
    const licExpired = getExpiryStatus(selectedManufacturer.mfg_license_expiry, 0) === 'expired';
    if (!isBlocked && !licExpired) return null;
    return {
      isBlocked,
      licExpired,
      message: isBlocked
        ? 'Manufacturer is marked "High Risk - PO Blocked" under Revised Schedule M compliance.'
        : `Manufacturer Mfg. License expired on ${selectedManufacturer.mfg_license_expiry}.`,
    };
  }, [selectedManufacturer]);

  const totals = useMemo(() => {
    const subtotal = items.reduce((sum, it) => sum + (Number(it.taxable_amount) || 0), 0);
    const itemsTax = items.reduce((sum, it) => sum + (Number(it.tax_amount) || 0), 0);
    const freight = Math.max(0, Number(freightCharges) || 0);
    const fGstPct = Math.max(0, Number(freightGstPercent) || 0);
    const freightTax = Number(((freight * fGstPct) / 100).toFixed(2));
    const totalTax = Number((itemsTax + freightTax).toFixed(2));
    const rawGrand = subtotal + freight + totalTax;
    const roundedGrand = Math.round(rawGrand);
    const roundOff = Number((roundedGrand - rawGrand).toFixed(2));

    const cgst = gstMode === 'CGST_SGST' ? Number((totalTax / 2).toFixed(2)) : 0;
    const sgst = gstMode === 'CGST_SGST' ? Number((totalTax - cgst).toFixed(2)) : 0;
    const igst = gstMode === 'IGST' ? totalTax : 0;

    return {
      subtotal: Number(subtotal.toFixed(2)),
      freight: Number(freight.toFixed(2)),
      freightGstPct: fGstPct,
      cgst,
      sgst,
      igst,
      roundOff,
      grandTotal: roundedGrand,
    };
  }, [items, freightCharges, freightGstPercent, gstMode]);

  const lastPoRateByComposition = useMemo(() => {
    const map = new Map<string, number>();
    for (const po of purchaseOrders) {
      for (const it of po.items || []) {
        const key = normalizeComposition(it.composition);
        if (key && !map.has(key) && Number(it.unit_rate) > 0) {
          map.set(key, Number(it.unit_rate));
        }
      }
    }
    return map;
  }, [purchaseOrders]);

  const stagedByManufacturer = useMemo(() => {
    const map = new Map<string, { manufacturerName: string; items: StagedPoItem[] }>();
    for (const it of stagedItems) {
      if (!map.has(it.manufacturerId)) {
        map.set(it.manufacturerId, { manufacturerName: it.manufacturerName, items: [] });
      }
      map.get(it.manufacturerId)!.items.push(it);
    }
    return map;
  }, [stagedItems]);

  const loadStagedForManufacturer = (mfgId: string) => {
    const group = stagedByManufacturer.get(mfgId);
    if (!group) return;
    setEditingPoId(null);
    setPoNumber('');
    setManufacturerId(mfgId);
    setLoadedFromStagingMfgId(mfgId);
    const loaded = group.items.map((s, idx) =>
      computeLineItem(
        {
          line_no: idx + 1,
          approval_id: s.approvalId,
          brand_name: '',
          composition: s.rawComposition,
          dosage_form: s.dosageForm || 'Tablet',
          packing: s.packing || '10x10',
          hsn_code: s.hsnCode || '3004',
          batch_qty: s.moq || 500,
          qty_unit: 'Strips / Units',
          unit_rate: Number(s.quotedRate) || 0,
          gst_percent: s.gstPercent !== null && s.gstPercent !== undefined ? Number(s.gstPercent) : 5,
          taxable_amount: 0,
          tax_amount: 0,
          line_total: 0,
          mrp_printed: null,
          packaging_notes: '',
        },
        idx + 1,
      ),
    );
    setItems(loaded.length > 0 ? loaded : [emptyLineItem(1)]);
    setStagedGroupPickerOpen(false);
    setSubView('builder');
    addToast(`Loaded ${loaded.length} staged item(s) for ${group.manufacturerName}.`, 'success');
  };

  const handleConvertStagedClick = () => {
    const mfgIds = Array.from(stagedByManufacturer.keys());
    if (mfgIds.length === 0) return;
    if (mfgIds.length === 1) {
      loadStagedForManufacturer(mfgIds[0]);
    } else {
      setStagedGroupPickerOpen(true);
    }
  };

  const approvalComboOptions = useMemo<PharmaSearchOption[]>(() => {
    const selectedList = manufacturerId
      ? approvals.filter((a) => a.manufacturer_id === manufacturerId)
      : [];
    const otherList = manufacturerId
      ? approvals.filter((a) => a.manufacturer_id !== manufacturerId)
      : approvals;
    const ordered = [...selectedList, ...otherList];

    return ordered.map((a) => {
      const isSelectedMfg = Boolean(manufacturerId) && a.manufacturer_id === manufacturerId;
      const mfgName = a.manufacturer?.manufacturer_name || '';
      return {
        id: a.id,
        group: isSelectedMfg
          ? `Approved by ${mfgName || 'Selected Plant'}`
          : manufacturerId
            ? 'Other Approved Plants (switches/shows plant)'
            : 'Approved Salts (auto-selects plant)',
        label: a.raw_composition,
        sublabel: [
          !isSelectedMfg ? mfgName : '',
          a.packing || a.dosage_form || '—',
          `HSN ${a.hsn_code || '3004'}`,
          `MOQ ${a.moq ?? '—'}`,
        ]
          .filter(Boolean)
          .join(' · '),
        badge: a.quoted_rate ? `₹${Number(a.quoted_rate).toFixed(2)}` : 'Quote?',
        badgeTone: a.quoted_rate ? 'emerald' : 'amber',
        searchText: `${a.raw_composition} ${a.normalized_composition} ${mfgName} ${a.packing || ''}`,
        value: a.raw_composition,
        payload: a,
      };
    });
  }, [approvals, manufacturerId]);

  const catalogComboOptions = useMemo<PharmaSearchOption[]>(() => {
    return canonicalProducts.map((p) => ({
      id: p.id,
      group: 'Madrosc Live Products Catalog',
      label: p.brandName,
      sublabel: `${p.composition || '—'} · ${p.packing || '—'}`,
      badge: p.stockStatus || `MRP ₹${Number(p.mrp || 0).toFixed(2)}`,
      badgeTone:
        p.stockStatus === 'Out of Stock'
          ? 'rose'
          : p.stockStatus === 'Low Stock'
          ? 'amber'
          : 'emerald',
      searchText: `${p.brandName} ${p.composition || ''} ${p.packing || ''}`,
      value: p.brandName,
      payload: p,
    }));
  }, [canonicalProducts]);

  const addFromApproval = (a: ManufacturerApprovalWithVendor) => {
    if (!manufacturerId && a.manufacturer_id) {
      setManufacturerId(a.manufacturer_id);
      addToast(`Selected manufacturer: ${a.manufacturer?.manufacturer_name || 'Plant'}.`, 'info');
    }
    const stale = isQuoteStale(a.rate_updated_at);
    const lastRate = lastPoRateByComposition.get(a.normalized_composition);
    if (stale) {
      addToast(`Warning: Quoted rate for "${a.raw_composition}" is >90 days old.`, 'info');
    } else if (lastRate && a.quoted_rate && a.quoted_rate > lastRate * 1.03) {
      const diffPct = (((a.quoted_rate - lastRate) / lastRate) * 100).toFixed(1);
      addToast(`Rate alert: Quoted ₹${a.quoted_rate} is +${diffPct}% higher than last PO rate (₹${lastRate}).`, 'error');
    }
    const line = computeLineItem(
      {
        line_no: items.length + 1,
        approval_id: a.id,
        brand_name: '',
        composition: a.raw_composition,
        dosage_form: a.dosage_form || 'Tablet',
        packing: a.packing || '10x10',
        hsn_code: a.hsn_code || '3004',
        batch_qty: a.moq || 500,
        qty_unit: 'Strips / Units',
        unit_rate: Number(a.quoted_rate) || 0,
        gst_percent: a.gst_percent !== null && a.gst_percent !== undefined ? Number(a.gst_percent) : 5,
        taxable_amount: 0,
        tax_amount: 0,
        line_total: 0,
        mrp_printed: null,
        packaging_notes: '',
      },
      items.length + 1,
    );
    setItems((prev) => {
      const clean = prev.length === 1 && !prev[0].composition && !prev[0].brand_name ? [] : prev;
      return [...clean, line];
    });
    setApprovalSearch('');
  };

  const addFromCatalog = (p: (typeof canonicalProducts)[number]) => {
    const line = computeLineItem(
      {
        line_no: items.length + 1,
        product_id: p.id,
        brand_name: p.brandName,
        composition: p.composition || '',
        dosage_form: '',
        packing: p.packing || '',
        hsn_code: p.hsnCode || '3004',
        batch_qty: 500,
        qty_unit: 'Strips / Units',
        unit_rate: 0,
        gst_percent: 5,
        taxable_amount: 0,
        tax_amount: 0,
        line_total: 0,
        mrp_printed: Number(p.mrp) || null,
        packaging_notes: '',
      },
      items.length + 1,
    );
    setItems((prev) => {
      const clean = prev.length === 1 && !prev[0].composition && !prev[0].brand_name ? [] : prev;
      return [...clean, line];
    });
    setCatalogSearch('');
  };

  const updateItemField = <K extends keyof PurchaseOrderItem>(
    idx: number,
    field: K,
    value: PurchaseOrderItem[K],
  ) => {
    setItems((prev) =>
      prev.map((row, i) => (i === idx ? computeLineItem({ ...row, [field]: value }, i + 1) : row)),
    );
  };

  const removeItem = (idx: number) => {
    setItems((prev) => {
      if (prev.length === 1) return [emptyLineItem(1)];
      return prev.filter((_, i) => i !== idx).map((r, i) => ({ ...r, line_no: i + 1 }));
    });
  };

  const resetBuilder = () => {
    setEditingPoId(null);
    setEditingRevisionNo(1);
    setPoNumber('');
    setPoDate(new Date().toISOString().slice(0, 10));
    setOrderType('Repeat Order');
    setRegulatoryScope('Drug / Pharma');
    setMailConfirmed(false);
    setFreightCharges('0');
    setFreightGstPercent('5');
    setArtworkCylinderNotes('');
    setSpecialInstructions('');
    setComplianceOverride(false);
    setLoadedFromStagingMfgId(null);
    setItems([emptyLineItem(1)]);
  };

  const handleSavePo = useCallback(
    async (andPrint = false) => {
      if (poSchemaMissing) {
        addToast('Run migration_phase7b_po_and_mnc_upgrades.sql in Supabase first.', 'error');
        return;
      }
      if (!selectedManufacturer) {
        addToast('Please select a manufacturer.', 'error');
        return;
      }
      if (complianceAlert && !complianceOverride) {
        addToast('Confirm the Compliance Warning checkbox to issue PO for this manufacturer.', 'error');
        return;
      }
      const validItems = items.filter((it) => it.composition.trim() || it.brand_name.trim());
      if (validItems.length === 0) {
        addToast('Add at least one line item with Brand Name or Composition.', 'error');
        return;
      }

      setSavingPo(true);
      try {
        let finalPoNumber = poNumber.trim();
        if (!finalPoNumber) {
          const { data: rpcNum, error: rpcErr } = await supabase.rpc('next_madrosc_po_number');
          if (!rpcErr && rpcNum) {
            finalPoNumber = String(rpcNum);
          } else {
            finalPoNumber = buildLocalPoNumber(purchaseOrders.map((p) => p.po_number));
          }
        }

        const coSnap = buildCompanySnapshot();
        const mfgSnap = buildManufacturerSnapshot(selectedManufacturer);
        const nowIso = new Date().toISOString();

        const poPayload = {
          po_number: finalPoNumber,
          po_date: poDate,
          manufacturer_id: selectedManufacturer.id,
          order_type: orderType,
          regulatory_scope: regulatoryScope,
          production_stage: mailConfirmed ? 'Confirmed on Mail' : 'PO Issued',
          mail_confirmed: mailConfirmed,
          mail_confirmed_at: mailConfirmed ? nowIso : null,
          expected_delivery_date: expectedDeliveryDate || null,
          gst_mode: gstMode,
          subtotal: totals.subtotal,
          freight_charges: totals.freight,
          freight_gst_percent: totals.freightGstPct,
          cgst_total: totals.cgst,
          sgst_total: totals.sgst,
          igst_total: totals.igst,
          round_off: totals.roundOff,
          grand_total: totals.grandTotal,
          payment_terms: paymentTerms.trim() || null,
          delivery_terms: deliveryTerms.trim() || null,
          artwork_cylinder_notes: artworkCylinderNotes.trim() || null,
          special_instructions: specialInstructions.trim() || null,
          company_snapshot: coSnap,
          manufacturer_snapshot: mfgSnap,
          updated_at: nowIso,
        };

        let savedPo: PurchaseOrder;
        if (editingPoId) {
          const nextRev = (editingRevisionNo || 1) + 1;
          const { data, error } = await supabase
            .from('purchase_orders')
            .update({
              ...poPayload,
              revision_no: nextRev,
              last_edited_at: nowIso,
              last_edited_by: user?.id ?? null,
            })
            .eq('id', editingPoId)
            .select('*')
            .single();
          if (error) throw error;
          await supabase.from('purchase_order_items').delete().eq('purchase_order_id', editingPoId);
          await supabase.from('purchase_order_stage_logs').insert({
            purchase_order_id: editingPoId,
            from_stage: (data as PurchaseOrder).production_stage,
            to_stage: (data as PurchaseOrder).production_stage,
            note: `PO edited by Super Admin (Rev ${nextRev})`,
            changed_by: user?.id ?? null,
            changed_by_email: user?.email ?? null,
          });
          savedPo = data as PurchaseOrder;
        } else {
          const { data, error } = await supabase
            .from('purchase_orders')
            .insert({ ...poPayload, created_by: user?.id ?? null })
            .select('*')
            .single();
          if (error) throw error;
          savedPo = data as PurchaseOrder;
          await supabase.from('purchase_order_stage_logs').insert({
            purchase_order_id: savedPo.id,
            from_stage: null,
            to_stage: savedPo.production_stage,
            note: `PO created (${orderType})`,
            changed_by: user?.id ?? null,
            changed_by_email: user?.email ?? null,
          });
        }

        const itemRows = validItems.map((it, idx) => ({
          purchase_order_id: savedPo.id,
          line_no: idx + 1,
          approval_id: it.approval_id || null,
          product_id: it.product_id || null,
          brand_name: (it.brand_name || it.composition).trim(),
          composition: (it.composition || it.brand_name).trim(),
          dosage_form: it.dosage_form || null,
          packing: it.packing || '10x10',
          hsn_code: it.hsn_code || '3004',
          batch_qty: Number(it.batch_qty) || 0,
          qty_unit: it.qty_unit || 'Strips / Units',
          unit_rate: Number(it.unit_rate) || 0,
          gst_percent: Number(it.gst_percent) || 5,
          taxable_amount: Number(it.taxable_amount) || 0,
          tax_amount: Number(it.tax_amount) || 0,
          line_total: Number(it.line_total) || 0,
          mrp_printed: it.mrp_printed ? Number(it.mrp_printed) : null,
          packaging_notes: it.packaging_notes?.trim() || null,
        }));

        const { error: itemsErr } = await supabase.from('purchase_order_items').insert(itemRows);
        if (itemsErr) throw itemsErr;

        if (loadedFromStagingMfgId === selectedManufacturer.id) {
          onClearStagedForManufacturer(selectedManufacturer.id);
        }

        const fullPo: PurchaseOrder = { ...savedPo, items: validItems };
        addToast(`Saved Proforma PO ${finalPoNumber}!`, 'success');
        onRefreshOrders();
        if (andPrint) {
          openPurchaseOrderPrintWindow({ po: fullPo });
        }
        resetBuilder();
        setSubView('tracker');
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Failed to save Proforma PO.', 'error');
      } finally {
        setSavingPo(false);
      }
    },
    [
      poSchemaMissing,
      selectedManufacturer,
      complianceAlert,
      complianceOverride,
      items,
      poNumber,
      poDate,
      orderType,
      regulatoryScope,
      mailConfirmed,
      expectedDeliveryDate,
      gstMode,
      totals,
      paymentTerms,
      deliveryTerms,
      artworkCylinderNotes,
      specialInstructions,
      editingPoId,
      user,
      purchaseOrders,
      loadedFromStagingMfgId,
      onClearStagedForManufacturer,
      onRefreshOrders,
      addToast,
    ],
  );

  // Keyboard shortcut: End key inside Builder saves & opens PDF preview
  useEffect(() => {
    if (subView !== 'builder') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'End' && (e.ctrlKey || e.metaKey || (e.target instanceof HTMLElement && e.target.tagName === 'INPUT'))) {
        e.preventDefault();
        void handleSavePo(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subView, handleSavePo]);

  const handleReorderAsRepeat = (po: PurchaseOrder) => {
    setEditingPoId(null);
    setPoNumber('');
    setPoDate(new Date().toISOString().slice(0, 10));
    setManufacturerId(po.manufacturer_id);
    setOrderType('Repeat Order');
    setRegulatoryScope((po.regulatory_scope as PurchaseRegulatoryScope) || 'Drug / Pharma');
    setGstMode((po.gst_mode as PurchaseGstMode) || 'IGST');
    setMailConfirmed(false);
    setPaymentTerms(po.payment_terms || '');
    setDeliveryTerms(po.delivery_terms || '');
    setArtworkCylinderNotes(po.artwork_cylinder_notes || 'Repeat artwork & existing cylinder');
    setItems(
      (po.items || []).map((it, idx) =>
        computeLineItem({ ...it, id: undefined, purchase_order_id: undefined, line_no: idx + 1 }, idx + 1),
      ),
    );
    setSubView('builder');
    addToast(`Cloned ${po.po_number} into a new Repeat Order PO.`, 'info');
  };

  const handleStageChange = async (po: PurchaseOrder, nextStage: string) => {
    try {
      const updates: Record<string, unknown> = {
        production_stage: nextStage,
        updated_at: new Date().toISOString(),
      };
      if (nextStage === 'GRN Received in Marg') {
        updates.delivered_at = new Date().toISOString().slice(0, 10);
      }
      if (nextStage === 'Artwork Approved' && !po.artwork_approved_at) {
        updates.artwork_approved_at = new Date().toISOString().slice(0, 10);
      }
      const { error } = await supabase.from('purchase_orders').update(updates).eq('id', po.id);
      if (error) throw error;
      await supabase.from('purchase_order_stage_logs').insert({
        purchase_order_id: po.id,
        from_stage: po.production_stage,
        to_stage: nextStage,
        note: `Stage updated via 60-Day Tracker`,
        changed_by: user?.id ?? null,
        changed_by_email: user?.email ?? null,
      });
      addToast(`${po.po_number} moved to "${nextStage}".`, 'success');
      onRefreshOrders();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to update stage.', 'error');
    }
  };

  const handleToggleMailConfirmed = async (po: PurchaseOrder) => {
    try {
      const next = !po.mail_confirmed;
      const { error } = await supabase
        .from('purchase_orders')
        .update({
          mail_confirmed: next,
          mail_confirmed_at: next ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', po.id);
      if (error) throw error;
      onRefreshOrders();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to toggle mail confirmation.', 'error');
    }
  };

  const handleArtworkDateChange = async (po: PurchaseOrder, dateVal: string) => {
    try {
      const { error } = await supabase
        .from('purchase_orders')
        .update({
          artwork_approved_at: dateVal || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', po.id);
      if (error) throw error;
      onRefreshOrders();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to update artwork date.', 'error');
    }
  };

  const openTimeline = async (po: PurchaseOrder) => {
    setTimelinePo(po);
    setLoadingLogs(true);
    try {
      const { data } = await supabase
        .from('purchase_order_stage_logs')
        .select('*')
        .eq('purchase_order_id', po.id)
        .order('changed_at', { ascending: false });
      setTimelineLogs((data || []) as PurchaseOrderStageLog[]);
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleEditExistingPo = (po: PurchaseOrder) => {
    setEditingPoId(po.id);
    setEditingRevisionNo(po.revision_no || 1);
    setPoNumber(po.po_number);
    setPoDate(po.po_date);
    setManufacturerId(po.manufacturer_id);
    setOrderType((po.order_type as PurchaseOrderType) || 'Repeat Order');
    setRegulatoryScope((po.regulatory_scope as PurchaseRegulatoryScope) || 'Drug / Pharma');
    setGstMode((po.gst_mode as PurchaseGstMode) || 'IGST');
    setMailConfirmed(Boolean(po.mail_confirmed));
    setExpectedDeliveryDate(po.expected_delivery_date || '');
    setFreightCharges(String(po.freight_charges ?? 0));
    setFreightGstPercent(String(po.freight_gst_percent ?? 5));
    setPaymentTerms(po.payment_terms || '');
    setDeliveryTerms(po.delivery_terms || '');
    setArtworkCylinderNotes(po.artwork_cylinder_notes || '');
    setSpecialInstructions(po.special_instructions || '');
    setComplianceOverride(false);
    setItems(
      (po.items && po.items.length > 0
        ? po.items.map((it, idx) => computeLineItem({ ...it, line_no: idx + 1 }, idx + 1))
        : [emptyLineItem(1)]),
    );
    setSubView('builder');
  };

  const handleSoftDeletePo = async () => {
    if (!deleteTargetPo) return;
    setDeletingPo(true);
    try {
      const { error } = await supabase
        .from('purchase_orders')
        .update({
          deleted_at: new Date().toISOString(),
          deleted_by: user?.id ?? null,
          delete_reason: deleteReason.trim() || null,
        })
        .eq('id', deleteTargetPo.id);
      if (error) throw error;
      addToast(`Moved ${deleteTargetPo.po_number} to Deleted POs.`, 'success');
      setDeleteTargetPo(null);
      setDeleteReason('');
      onRefreshOrders();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to delete PO.', 'error');
    } finally {
      setDeletingPo(false);
    }
  };

  const handleRestorePo = async (po: PurchaseOrder) => {
    try {
      const { error } = await supabase
        .from('purchase_orders')
        .update({
          deleted_at: null,
          deleted_by: null,
          delete_reason: null,
        })
        .eq('id', po.id);
      if (error) throw error;
      addToast(`Restored ${po.po_number}.`, 'success');
      onRefreshOrders();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to restore PO.', 'error');
    }
  };

  const handlePurgePoForever = async () => {
    if (!purgeTargetPo) return;
    setDeletingPo(true);
    try {
      const { error } = await supabase
        .from('purchase_orders')
        .delete()
        .eq('id', purgeTargetPo.id);
      if (error) throw error;
      addToast(`Permanently deleted ${purgeTargetPo.po_number}.`, 'success');
      setPurgeTargetPo(null);
      onRefreshOrders();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to permanently delete PO.', 'error');
    } finally {
      setDeletingPo(false);
    }
  };

  const activeOrders = useMemo(
    () => purchaseOrders.filter((po) => !po.deleted_at),
    [purchaseOrders],
  );
  const deletedOrders = useMemo(
    () => purchaseOrders.filter((po) => Boolean(po.deleted_at)),
    [purchaseOrders],
  );

  const filteredOrders = useMemo(() => {
    const source = showDeletedPos ? deletedOrders : activeOrders;
    const q = trackerSearch.trim().toLowerCase();
    return source.filter((po) => {
      if (filterMfg && po.manufacturer_id !== filterMfg) return false;
      if (filterOrderType && po.order_type !== filterOrderType) return false;
      if (filterStage && po.production_stage !== filterStage) return false;
      if (filterMail === 'yes' && !po.mail_confirmed) return false;
      if (filterMail === 'no' && po.mail_confirmed) return false;
      if (filterOverdueOnly && !isPoOverdue(po).overdue) return false;
      if (q) {
        const hay = `${po.po_number} ${po.manufacturer_snapshot?.manufacturer_name || ''} ${(po.items || []).map((i) => `${i.brand_name} ${i.composition}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeOrders, deletedOrders, showDeletedPos, trackerSearch, filterMfg, filterOrderType, filterStage, filterMail, filterOverdueOnly]);

  // --- Marg Low-Stock & 65d Runway Reorder Queue ---
  const lostDemandMap = useMemo(() => {
    const cutoff = Date.now() - 30 * 86_400_000;
    const map = new Map<string, { boxes: number; value: number; count: number }>();
    for (const ev of lostOrderEvents) {
      if (ev.reasonCode !== 'out_of_stock') continue;
      if (new Date(ev.createdAt).getTime() < cutoff) continue;
      const keys = [
        ev.productId ? `id:${ev.productId}` : '',
        `brand:${(ev.brandName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      ].filter(Boolean);
      for (const k of keys) {
        const cur = map.get(k) || { boxes: 0, value: 0, count: 0 };
        cur.boxes += Number(ev.estimatedBoxes) || 0;
        cur.value += Number(ev.estimatedValue) || 0;
        cur.count += 1;
        map.set(k, cur);
      }
    }
    return map;
  }, [lostOrderEvents]);

  const reorderQueue = useMemo(() => {
    const openPos = activeOrders.filter((po) => !isPoClosed(po.production_stage));
    const runwayEntries = computePurchaseStockRunway({
      products: canonicalProducts,
      invoices: appInvoices,
      sales: appSales,
      defaultThresholdDays: 65,
    });
    const runwayById = new Map(runwayEntries.map((r) => [r.product.id, r]));

    return canonicalProducts
      .filter((p) => {
        if (p.status === 'Inactive') return false;
        if (runwayById.has(p.id)) return true;
        return p.stockQty !== null && p.stockQty !== undefined && Number(p.stockQty) <= 50;
      })
      .map((p) => {
        const runway = runwayById.get(p.id) || null;
        const brandKey = (p.brandName || '').trim().toLowerCase();
        const normComp = normalizeComposition(p.composition);
        const existingOpenPo = openPos.find((po) =>
          (po.items || []).some(
            (it) =>
              (it.brand_name || '').trim().toLowerCase() === brandKey ||
              (normComp && normalizeComposition(it.composition) === normComp),
          ),
        );
        const matchedApprovals = normComp
          ? approvals.filter((a) => a.normalized_composition === normComp)
          : [];
        const lostStats =
          lostDemandMap.get(`id:${p.id}`) ||
          lostDemandMap.get(`brand:${brandKey.replace(/[^a-z0-9]/g, '')}`) ||
          null;
        return {
          product: p,
          runway,
          existingOpenPo: existingOpenPo || null,
          matchedApprovals,
          lostStats,
        };
      })
      .sort((a, b) => {
        const aZero = Number(a.product.stockQty ?? 0) <= 0 ? 0 : 1;
        const bZero = Number(b.product.stockQty ?? 0) <= 0 ? 0 : 1;
        if (aZero !== bZero) return aZero - bZero;
        const aLost = a.lostStats?.value || 0;
        const bLost = b.lostStats?.value || 0;
        if (aLost !== bLost) return bLost - aLost;
        const aDays = a.runway?.daysOfStock ?? 9999;
        const bDays = b.runway?.daysOfStock ?? 9999;
        if (aDays !== bDays) return aDays - bDays;
        return Number(a.product.stockQty ?? 0) - Number(b.product.stockQty ?? 0);
      });
  }, [canonicalProducts, appInvoices, appSales, purchaseOrders, approvals, lostDemandMap]);

  const queueReorderItem = (entry: (typeof reorderQueue)[number]) => {
    const firstMatch = entry.matchedApprovals[0];
    if (firstMatch && !manufacturerId) {
      setManufacturerId(firstMatch.manufacturer_id);
    }
    setOrderType('Repeat Order');
    const suggestedBatchQty = Math.max(
      firstMatch?.moq || 500,
      Math.min(5000, entry.runway?.recommendedReorderQty || 0),
    );
    const line = computeLineItem(
      {
        line_no: items.length + 1,
        approval_id: firstMatch?.id || null,
        product_id: entry.product.id,
        brand_name: entry.product.brandName,
        composition: entry.product.composition || '',
        dosage_form: firstMatch?.dosage_form || '',
        packing: entry.product.packing || firstMatch?.packing || '10x10',
        hsn_code: entry.product.hsnCode || firstMatch?.hsn_code || '3004',
        batch_qty: suggestedBatchQty,
        qty_unit: 'Strips / Units',
        unit_rate: Number(firstMatch?.quoted_rate) || 0,
        gst_percent: firstMatch?.gst_percent ?? 5,
        taxable_amount: 0,
        tax_amount: 0,
        line_total: 0,
        mrp_printed: Number(entry.product.mrp) || null,
        packaging_notes: 'Marg low-stock repeat batch',
      },
      items.length + 1,
    );
    setItems((prev) => {
      const clean = prev.length === 1 && !prev[0].composition && !prev[0].brand_name ? [] : prev;
      return [...clean, line];
    });
    setSubView('builder');
    addToast(`Queued ${entry.product.brandName} into Repeat PO Builder.`, 'success');
  };

  return (
    <div className="space-y-4">
      {poSchemaMissing && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-50/80 dark:bg-amber-950/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Database migration required (Phase 7B)</p>
            <p className="mt-0.5">
              Run <code className="rounded bg-amber-200/60 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/50">supabase/migrations/migration_phase7b_po_and_mnc_upgrades.sql</code> in the Supabase SQL Editor to enable Proforma POs, immutable snapshots, and the 60-day production audit trail.
            </p>
          </div>
        </div>
      )}

      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'builder' as PoSubView, label: '+ Create / Edit Proforma PO', icon: Plus },
            { id: 'tracker' as PoSubView, label: `Active POs & 60-Day Tracker (${purchaseOrders.length})`, icon: Clock },
            { id: 'reorder' as PoSubView, label: `Marg Low-Stock Reorder Queue (${reorderQueue.length})`, icon: PackageSearch },
          ].map((sv) => {
            const Icon = sv.icon;
            const active = subView === sv.id;
            return (
              <button
                key={sv.id}
                type="button"
                onClick={() => setSubView(sv.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <Icon className="size-3.5" />
                {sv.label}
              </button>
            );
          })}
        </div>

        {stagedItems.length > 0 && (
          <button
            type="button"
            onClick={handleConvertStagedClick}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
          >
            <ClipboardCheck className="size-3.5" />
            Convert Staged Items to PO ({stagedItems.length})
          </button>
        )}
      </div>

      {/* Multi-manufacturer staged chooser modal */}
      {stagedGroupPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">Select Manufacturer for PO</h3>
              <button
                type="button"
                onClick={() => setStagedGroupPickerOpen(false)}
                className="rounded p-1 hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Your staged tray has items from multiple manufacturers. Pick which manufacturer to generate a PO for first — remaining items stay staged.
            </p>
            <div className="space-y-2">
              {Array.from(stagedByManufacturer.entries()).map(([mfgId, group]) => (
                <button
                  key={mfgId}
                  type="button"
                  onClick={() => loadStagedForManufacturer(mfgId)}
                  className="w-full flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2.5 text-xs font-semibold hover:bg-primary/10 hover:border-primary/40 cursor-pointer"
                >
                  <span>{group.manufacturerName}</span>
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                    {group.items.length} item{group.items.length === 1 ? '' : 's'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUB-VIEW 1: PROFORMA PO BUILDER ==================== */}
      {subView === 'builder' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  {editingPoId
                    ? `Editing PO #${poNumber} (Rev ${editingRevisionNo})`
                    : 'New Proforma Purchase Order'}
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Keyboard-first Marg-style entry: Tab/Enter across cells · Ctrl+End to Save &amp; Preview A4 PDF · Immutable letterhead snapshot saved on commit.
                </p>
              </div>
              <button
                type="button"
                onClick={resetBuilder}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {editingPoId ? 'Cancel Edit' : 'Reset Form'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="lg:col-span-2">
                <label className="font-semibold text-muted-foreground">Manufacturer / Plant *</label>
                <select
                  value={manufacturerId}
                  onChange={(e) => setManufacturerId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground font-semibold"
                >
                  <option value="">Select manufacturer...</option>
                  {manufacturers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.manufacturer_name} {m.city ? `(${m.city})` : ''} {m.state_code ? `[${m.state_code}]` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-muted-foreground">Order Type</label>
                <select
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as PurchaseOrderType)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground font-semibold"
                >
                  <option value="Repeat Order">Repeat Order</option>
                  <option value="New Order">New Order</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-muted-foreground">Regulatory Scope</label>
                <select
                  value={regulatoryScope}
                  onChange={(e) => setRegulatoryScope(e.target.value as PurchaseRegulatoryScope)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
                >
                  {PO_REGULATORY_SCOPES.map((sc) => (
                    <option key={sc} value={sc}>{sc}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-muted-foreground">PO Date</label>
                <input
                  type="date"
                  value={poDate}
                  onChange={(e) => setPoDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="font-semibold text-muted-foreground">Expected Delivery Date</label>
                <input
                  type="date"
                  value={expectedDeliveryDate}
                  onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
                />
              </div>

              <div>
                <label className="font-semibold text-muted-foreground">GST Mode (auto from State Code)</label>
                <select
                  value={gstMode}
                  onChange={(e) => setGstMode(e.target.value as PurchaseGstMode)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground font-semibold"
                >
                  <option value="IGST">IGST (Inter-State)</option>
                  <option value="CGST_SGST">CGST + SGST (Chandigarh 04)</option>
                </select>
              </div>

              <div className="flex items-end">
                <label className="w-full inline-flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 cursor-pointer font-semibold text-foreground">
                  <input
                    type="checkbox"
                    checked={mailConfirmed}
                    onChange={(e) => setMailConfirmed(e.target.checked)}
                    className="rounded border-input text-primary"
                  />
                  Confirmed on Mail
                </label>
              </div>
            </div>

            {/* Compliance Gate Banner */}
            {complianceAlert && (
              <div className="rounded-xl border border-rose-500/50 bg-rose-50/70 dark:bg-rose-950/30 p-3.5 text-xs text-rose-900 dark:text-rose-200 space-y-2">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="size-4 shrink-0 mt-0.5 text-rose-600" />
                  <div>
                    <p className="font-bold">Compliance Warning Gate</p>
                    <p className="mt-0.5">{complianceAlert.message}</p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={complianceOverride}
                    onChange={(e) => setComplianceOverride(e.target.checked)}
                    className="rounded border-rose-500 text-rose-600"
                  />
                  Super Admin Override: Acknowledge risk &amp; allow PO issuance
                </label>
              </div>
            )}

            {/* Quick Pre-load Search Bars (PharmaSearchCombobox) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-xs">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">
                  Quick Add from Manufacturer&apos;s Approved List (initials search)
                </label>
                <PharmaSearchCombobox
                  value={approvalSearch}
                  onChange={setApprovalSearch}
                  onSelect={(opt) => {
                    if (opt.payload) addFromApproval(opt.payload as ManufacturerApprovalWithVendor);
                  }}
                  options={approvalComboOptions}
                  placeholder={manufacturerId ? 'Type salt initials e.g. acec para, cef...' : 'Type salt initials e.g. acec para, cef (auto-selects plant)...'}
                  inputClassName="w-full rounded-lg border border-input bg-background pl-9 pr-8 py-2 text-xs text-foreground disabled:opacity-50"
                />
              </div>

              <div>
                <label className="font-semibold text-muted-foreground block mb-1">
                  Quick Add from Madrosc Live Products Catalog
                </label>
                <PharmaSearchCombobox
                  value={catalogSearch}
                  onChange={setCatalogSearch}
                  onSelect={(opt) => {
                    if (opt.payload) addFromCatalog(opt.payload as (typeof canonicalProducts)[number]);
                  }}
                  options={catalogComboOptions}
                  placeholder={loadingProducts ? 'Loading catalog...' : 'Type brand initials or salt...'}
                  inputClassName="w-full rounded-lg border border-input bg-background pl-9 pr-8 py-2 text-xs text-foreground"
                />
              </div>
            </div>
          </div>

          {/* Line Items Table */}
          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-border bg-muted/60 text-[10px] font-bold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2.5 w-8">#</th>
                    <th className="px-2 py-2.5 min-w-[140px]">Brand Name</th>
                    <th className="px-2 py-2.5 min-w-[200px]">Composition / Salt</th>
                    <th className="px-2 py-2.5 min-w-[105px]">Packing</th>
                    <th className="px-2 py-2.5 w-[70px]">HSN</th>
                    <th className="px-2 py-2.5 w-[80px] text-right">Batch Qty</th>
                    <th className="px-2 py-2.5 w-[82px] text-right">Rate (₹)</th>
                    <th className="px-2 py-2.5 w-[68px] text-right">GST %</th>
                    <th className="px-2 py-2.5 w-[86px] text-right">Total (₹)</th>
                    <th className="px-2 py-2.5 w-[76px] text-right">MRP (₹)</th>
                    <th className="px-2 py-2.5 min-w-[140px]">Artwork / Pack Notes</th>
                    <th className="px-2 py-2.5 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="px-2 py-1.5 font-mono text-muted-foreground">{idx + 1}</td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={it.brand_name}
                          onChange={(e) => updateItemField(idx, 'brand_name', e.target.value)}
                          placeholder="e.g. Madocef-200"
                          className="w-full rounded border border-input bg-background px-2 py-1 text-[11px]"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <PharmaSearchCombobox
                          hideIcon
                          value={it.composition}
                          onChange={(val) => updateItemField(idx, 'composition', val)}
                          onSelect={(opt) => {
                            const a = opt.payload as ManufacturerApprovalWithVendor | undefined;
                            if (!a) return;
                            if (!manufacturerId && a.manufacturer_id) {
                              setManufacturerId(a.manufacturer_id);
                              addToast(`Selected manufacturer: ${a.manufacturer?.manufacturer_name || 'Plant'}.`, 'info');
                            } else if (manufacturerId && a.manufacturer_id !== manufacturerId) {
                              addToast(`Filled composition & rate from ${a.manufacturer?.manufacturer_name || 'another plant'}.`, 'info');
                            }
                            setItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? computeLineItem(
                                      {
                                        ...row,
                                        approval_id: a.id,
                                        composition: a.raw_composition,
                                        dosage_form: a.dosage_form || row.dosage_form || 'Tablet',
                                        packing: a.packing || row.packing || '10x10',
                                        hsn_code: a.hsn_code || row.hsn_code || '3004',
                                        batch_qty: a.moq || row.batch_qty || 500,
                                        unit_rate: Number(a.quoted_rate) || row.unit_rate || 0,
                                        gst_percent:
                                          a.gst_percent !== null && a.gst_percent !== undefined
                                            ? Number(a.gst_percent)
                                            : row.gst_percent,
                                      },
                                      i + 1,
                                    )
                                  : row,
                              ),
                            );
                          }}
                          options={approvalComboOptions}
                          placeholder="Type salt initials e.g. acec, cef..."
                          inputClassName="w-full rounded border border-input bg-background px-2 py-1 text-[11px]"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={it.packing}
                          onChange={(e) => updateItemField(idx, 'packing', e.target.value)}
                          className="w-full rounded border border-input bg-background px-2 py-1 text-[11px]"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={it.hsn_code}
                          onChange={(e) => updateItemField(idx, 'hsn_code', e.target.value)}
                          className="w-full rounded border border-input bg-background px-1.5 py-1 font-mono text-[11px]"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          value={it.batch_qty}
                          onChange={(e) => updateItemField(idx, 'batch_qty', Number(e.target.value))}
                          className="w-full rounded border border-input bg-background px-2 py-1 text-right text-[11px]"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={it.unit_rate}
                          onChange={(e) => updateItemField(idx, 'unit_rate', Number(e.target.value))}
                          className="w-full rounded border border-input bg-background px-2 py-1 text-right text-[11px] tabular-nums"
                        />
                        {(() => {
                          const bench = findLastPoUnitRate(purchaseOrders, {
                            excludePoId: editingPoId,
                            brandName: it.brand_name,
                            composition: it.composition,
                          });
                          if (!bench) return null;
                          const curr = Number(it.unit_rate) || 0;
                          const deltaPct =
                            bench.unitRate > 0 && curr > 0
                              ? ((curr - bench.unitRate) / bench.unitRate) * 100
                              : null;
                          const isHigher = deltaPct !== null && deltaPct > 0.5;
                          const isLower = deltaPct !== null && deltaPct < -0.5;
                          return (
                            <div
                              title={`Last ordered on ${bench.poNumber} (${bench.poDate})`}
                              className={`mt-0.5 text-right text-[9px] font-bold tabular-nums whitespace-nowrap ${
                                isHigher
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : isLower
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-500 dark:text-muted-foreground'
                              }`}
                            >
                              Last: ₹{bench.unitRate.toFixed(2)}
                              {deltaPct !== null && Math.abs(deltaPct) >= 0.5 && (
                                <span className="ml-0.5">
                                  ({deltaPct > 0 ? '+' : ''}
                                  {deltaPct.toFixed(1)}%)
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          value={it.gst_percent}
                          onChange={(e) => updateItemField(idx, 'gst_percent', Number(e.target.value))}
                          className="w-full rounded border border-input bg-background px-1 py-1 text-right text-[11px]"
                        >
                          {GST_SLABS.map((g) => (
                            <option key={g} value={g}>{g}%</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1.5 text-right font-bold text-foreground whitespace-nowrap">
                        {formatINR(it.line_total)}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={it.mrp_printed ?? ''}
                          onChange={(e) =>
                            updateItemField(idx, 'mrp_printed', e.target.value ? Number(e.target.value) : null)
                          }
                          placeholder="Opt."
                          className="w-full rounded border border-input bg-background px-1.5 py-1 text-right text-[11px]"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={it.packaging_notes || ''}
                          onChange={(e) => updateItemField(idx, 'packaging_notes', e.target.value)}
                          placeholder="New Cylinder / Repeat Foil"
                          className="w-full rounded border border-input bg-background px-2 py-1 text-[11px]"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          className="rounded p-1 text-muted-foreground hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-border bg-muted/20 px-3 py-2">
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, emptyLineItem(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-bold hover:bg-muted cursor-pointer"
              >
                <Plus className="size-3.5" /> Add Row
              </button>
            </div>
          </div>

          {/* Commercial Terms & Totals Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            <div className="lg:col-span-2 rounded-xl border border-border bg-card p-4 shadow-sm space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-muted-foreground">Payment Terms</label>
                  <input
                    type="text"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground">Delivery Terms</label>
                  <input
                    type="text"
                    value={deliveryTerms}
                    onChange={(e) => setDeliveryTerms(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground">Freight Charges (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={freightCharges}
                    onChange={(e) => setFreightCharges(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground">Freight GST %</label>
                  <select
                    value={freightGstPercent}
                    onChange={(e) => setFreightGstPercent(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  >
                    {GST_SLABS.map((g) => (
                      <option key={g} value={String(g)}>{g}%</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-muted-foreground">Artwork &amp; Cylinder Ownership Notes</label>
                  <input
                    type="text"
                    value={artworkCylinderNotes}
                    onChange={(e) => setArtworkCylinderNotes(e.target.value)}
                    placeholder="e.g. New Printing Cylinder — Owned by Madrosc Pharma; Foil Spec: 25 Micron Alu-Alu"
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-muted-foreground">Special Instructions</label>
                  <textarea
                    rows={2}
                    value={specialInstructions}
                    onChange={(e) => setSpecialInstructions(e.target.value)}
                    placeholder="Batch coding, shipper carton label, COA mail contact..."
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-primary/30 bg-card p-4 shadow-sm flex flex-col justify-between space-y-3">
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal (Taxable)</span>
                  <span className="font-semibold">{formatINR(totals.subtotal)}</span>
                </div>
                {totals.freight > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Freight ({totals.freightGstPct}% GST)</span>
                    <span className="font-semibold">{formatINR(totals.freight)}</span>
                  </div>
                )}
                {gstMode === 'CGST_SGST' ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">CGST</span>
                      <span className="font-semibold">{formatINR(totals.cgst)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">SGST</span>
                      <span className="font-semibold">{formatINR(totals.sgst)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">IGST</span>
                    <span className="font-semibold">{formatINR(totals.igst)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Round Off</span>
                  <span className="font-mono">{totals.roundOff >= 0 ? `+${totals.roundOff.toFixed(2)}` : totals.roundOff.toFixed(2)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-base font-extrabold text-primary">
                  <span>Grand Total</span>
                  <span>{formatINR(totals.grandTotal)}</span>
                </div>
                <p className="text-[10px] text-muted-foreground italic">
                  {numberToIndianWords(totals.grandTotal)}
                </p>
              </div>

              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  disabled={savingPo}
                  onClick={() => void handleSavePo(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer disabled:opacity-50"
                >
                  <Printer className="size-3.5" />
                  {savingPo ? 'Saving...' : 'Save & Download A4 Proforma PO PDF'}
                </button>
                <button
                  type="button"
                  disabled={savingPo}
                  onClick={() => void handleSavePo(false)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-xs font-bold text-foreground hover:bg-muted cursor-pointer disabled:opacity-50"
                >
                  <Save className="size-3.5" />
                  Save PO Only
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUB-VIEW 2: ACTIVE POs & 60-DAY TRACKER ==================== */}
      {subView === 'tracker' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-card p-3.5 shadow-sm flex flex-wrap items-center gap-2 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                type="text"
                value={trackerSearch}
                onChange={(e) => setTrackerSearch(e.target.value)}
                placeholder="Search PO #, manufacturer, brand, or salt..."
                className="w-full rounded-lg border border-input bg-background pl-8 pr-3 py-1.5"
              />
            </div>
            <select
              value={filterMfg}
              onChange={(e) => setFilterMfg(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5"
            >
              <option value="">All Manufacturers</option>
              {manufacturers.map((m) => (
                <option key={m.id} value={m.id}>{m.manufacturer_name}</option>
              ))}
            </select>
            <select
              value={filterOrderType}
              onChange={(e) => setFilterOrderType(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5"
            >
              <option value="">All Order Types</option>
              <option value="New Order">New Order</option>
              <option value="Repeat Order">Repeat Order</option>
            </select>
            <select
              value={filterStage}
              onChange={(e) => setFilterStage(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5"
            >
              <option value="">All Stages</option>
              {PO_PRODUCTION_STAGES.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
            <select
              value={filterMail}
              onChange={(e) => setFilterMail(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5"
            >
              <option value="">Mail: All</option>
              <option value="yes">Confirmed</option>
              <option value="no">Pending</option>
            </select>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 font-bold text-rose-700 dark:text-rose-300 cursor-pointer">
              <input
                type="checkbox"
                checked={filterOverdueOnly}
                onChange={(e) => setFilterOverdueOnly(e.target.checked)}
              />
              Overdue Only
            </label>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowDeletedPos((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${
                  showDeletedPos
                    ? 'border-rose-500 bg-rose-600 text-white'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                }`}
              >
                <Trash2 className="size-3" />
                Deleted POs ({deletedOrders.length})
              </button>
            )}
          </div>

          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            {filteredOrders.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-foreground">No Proforma POs found</p>
                <p className="text-xs text-muted-foreground">
                  Create your first PO using <span className="font-bold text-primary">+ Create / Edit Proforma PO</span> or convert staged items from Approval Finder.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[10px] font-bold uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5">PO # &amp; Date</th>
                      <th className="px-3 py-2.5">Manufacturer</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5 text-right">Items / Total</th>
                      <th className="px-3 py-2.5 text-center">Mail</th>
                      <th className="px-3 py-2.5">Artwork Approved</th>
                      <th className="px-3 py-2.5 text-center">Days</th>
                      <th className="px-3 py-2.5">Current Stage</th>
                      <th className="px-3 py-2.5">Expected</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredOrders.map((po) => {
                      const delivered = isPoDelivered(po.production_stage);
                      const overdueInfo = isPoOverdue(po);
                      const rowClass = delivered
                        ? 'bg-emerald-50/60 dark:bg-emerald-950/20'
                        : overdueInfo.overdue
                        ? 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200 font-bold'
                        : 'hover:bg-muted/20';

                      return (
                        <tr key={po.id} className={rowClass}>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="font-mono font-bold">{po.po_number}</div>
                            <div className="text-[10px] opacity-75">{po.po_date}</div>
                          </td>
                          <td className="px-3 py-2.5 max-w-[180px] truncate">
                            {po.manufacturer_snapshot?.manufacturer_name || '—'}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              po.order_type === 'New Order'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                            }`}>
                              {po.order_type}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="font-bold">{formatINR(po.grand_total)}</div>
                            <div className="text-[10px] opacity-75">{(po.items || []).length} item(s)</div>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => void handleToggleMailConfirmed(po)}
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                                po.mail_confirmed
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-muted text-muted-foreground hover:bg-amber-100'
                              }`}
                            >
                              <Mail className="size-2.5" />
                              {po.mail_confirmed ? 'Yes' : 'No'}
                            </button>
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="date"
                              value={po.artwork_approved_at || ''}
                              onChange={(e) => void handleArtworkDateChange(po, e.target.value)}
                              className="rounded border border-input bg-background px-1.5 py-1 text-[11px] font-normal text-foreground"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {overdueInfo.daysSinceArtwork !== null ? (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                  overdueInfo.daysSinceArtwork > 60 && !delivered
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-muted text-foreground'
                                }`}
                              >
                                {overdueInfo.daysSinceArtwork}d
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              value={po.production_stage}
                              onChange={(e) => void handleStageChange(po, e.target.value)}
                              className="rounded border border-input bg-background px-2 py-1 text-[11px] font-semibold text-foreground"
                            >
                              {PO_PRODUCTION_STAGES.map((st) => (
                                <option key={st} value={st}>{st}</option>
                              ))}
                            </select>
                            {delivered && (
                              <span className="ml-1 inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" /> Delivered
                              </span>
                            )}
                            {overdueInfo.overdue && !delivered && (
                              <div className="text-[10px] font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">
                                OVERDUE: {overdueInfo.reason}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-[11px]">
                            {po.expected_delivery_date || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {showDeletedPos && isSuperAdmin ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleRestorePo(po)}
                                    title="Restore PO"
                                    className="inline-flex items-center gap-1 rounded px-2 py-1 border border-emerald-500/40 bg-emerald-500/10 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                                  >
                                    <RotateCcw className="size-3" /> Restore
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPurgeTargetPo(po)}
                                    title="Delete Forever"
                                    className="inline-flex items-center gap-1 rounded px-2 py-1 border border-rose-500/40 bg-rose-500/10 text-[10px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                                  >
                                    <Trash2 className="size-3" /> Delete Forever
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openPurchaseOrderPrintWindow({ po })}
                                    title="View / Download A4 PDF"
                                    className="rounded p-1.5 border border-border bg-background hover:bg-muted text-foreground cursor-pointer"
                                  >
                                    <Printer className="size-3.5" />
                                  </button>
                                  {isSuperAdmin && (
                                    <button
                                      type="button"
                                      onClick={() => handleEditExistingPo(po)}
                                      title="Edit PO (Super Admin)"
                                      className="rounded p-1.5 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 cursor-pointer"
                                    >
                                      <Pencil className="size-3.5" />
                                    </button>
                                  )}
                                  {isSuperAdmin && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDeleteTargetPo(po);
                                        setDeleteReason('');
                                      }}
                                      title="Delete PO (Super Admin)"
                                      className="rounded p-1.5 border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 cursor-pointer"
                                    >
                                      <Trash2 className="size-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(buildPoWhatsAppSummary(po));
                                      addToast(`Copied WhatsApp / Email summary for ${po.po_number}.`, 'success');
                                    }}
                                    title="Copy WhatsApp / Email PO Dispatch Summary"
                                    className="rounded p-1.5 border border-border bg-background hover:bg-muted text-foreground cursor-pointer"
                                  >
                                    <Copy className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleReorderAsRepeat(po)}
                                    title="Re-Order as Repeat PO"
                                    className="rounded p-1.5 border border-border bg-background hover:bg-primary/10 text-primary cursor-pointer"
                                  >
                                    <Repeat className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void openTimeline(po)}
                                    title="Stage Audit Timeline"
                                    className="rounded p-1.5 border border-border bg-background hover:bg-muted text-foreground cursor-pointer"
                                  >
                                    <History className="size-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== SUB-VIEW 3: MARG LOW-STOCK REORDER QUEUE ==================== */}
      {subView === 'reorder' && (
        <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
          <div className="border-b border-border px-4 py-3 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                Marg ≤65d Runway &amp; Low-Stock Reorder Queue ({reorderQueue.length})
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Live stock &amp; 60d billing velocity (WHO-GMP lead-time runway) + 30d missed stockout demand cross-checked against open POs.
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshOrders}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-semibold hover:bg-muted cursor-pointer"
            >
              <RefreshCw className="size-3" /> Recheck Open POs
            </button>
          </div>
          {reorderQueue.length === 0 ? (
            <div className="p-10 text-center text-xs text-muted-foreground">
              No low-runway (&le;65 days) or low-stock (&le;50 units) SKUs detected in live Marg Daily Sync data.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-[10px] font-bold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Brand Name &amp; Composition</th>
                    <th className="px-4 py-2.5">Packing</th>
                    <th className="px-4 py-2.5 text-right">Marg Stock</th>
                    <th className="px-4 py-2.5">Runway / 60d Velocity</th>
                    <th className="px-4 py-2.5 text-right">Missed Demand (30d)</th>
                    <th className="px-4 py-2.5">Approved Plants</th>
                    <th className="px-4 py-2.5">Open PO Guard</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {reorderQueue.map((entry) => (
                    <tr key={entry.product.id} className="hover:bg-muted/20">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-foreground">{entry.product.brandName}</div>
                        <div className="text-[10px] text-muted-foreground">{entry.product.composition || '—'}</div>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">{entry.product.packing || '—'}</td>
                      <td className="px-4 py-2.5 text-right font-extrabold tabular-nums">
                        <span className={Number(entry.product.stockQty ?? 0) <= 0 ? 'text-rose-600' : 'text-amber-600'}>
                          {Number(entry.product.stockQty ?? 0).toLocaleString('en-IN')}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[11px]">
                        {entry.runway ? (
                          <div>
                            <span
                              className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                entry.runway.daysOfStock !== null && entry.runway.daysOfStock <= 25
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              }`}
                            >
                              {entry.runway.reasonTag}
                            </span>
                            {entry.runway.dailyVelocity > 0 && (
                              <div className="mt-0.5 text-[10px] text-muted-foreground tabular-nums">
                                {entry.runway.dailyVelocity.toFixed(1)}/d ({entry.runway.units60d} in 60d · Rec: {entry.runway.recommendedReorderQty.toLocaleString('en-IN')})
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">Low buffer (&le;50)</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {entry.lostStats ? (
                          <div>
                            <div className="font-bold text-rose-600 dark:text-rose-400">
                              {formatINR(entry.lostStats.value)}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {entry.lostStats.boxes} boxes ({entry.lostStats.count}x)
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-muted-foreground">
                        {entry.matchedApprovals.length > 0
                          ? `${entry.matchedApprovals.length} vendor(s) matched`
                          : 'No salt match yet'}
                      </td>
                      <td className="px-4 py-2.5">
                        {entry.existingOpenPo ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            Already Ordered — {entry.existingOpenPo.po_number} ({entry.existingOpenPo.production_stage})
                          </span>
                        ) : (
                          <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                            Clear to Order
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => queueReorderItem(entry)}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1.5 text-[11px] font-bold text-primary hover:bg-primary/20 cursor-pointer"
                        >
                          <Plus className="size-3" /> Queue into Repeat PO
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Soft-Delete PO Confirmation Modal (Super Admin) */}
      {deleteTargetPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl space-y-3 text-xs">
            <h3 className="text-sm font-bold text-foreground">Delete Purchase Order?</h3>
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
              <div><strong>PO #:</strong> {deleteTargetPo.po_number}</div>
              <div><strong>Manufacturer:</strong> {deleteTargetPo.manufacturer_snapshot?.manufacturer_name || '—'}</div>
              <div><strong>Date:</strong> {deleteTargetPo.po_date} · <strong>Total:</strong> {formatINR(deleteTargetPo.grand_total)}</div>
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Reason (optional)</label>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. Test PO / Duplicate entry"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Safe soft-delete: hides from active lists, KPIs, and Marg reorder guards. You can restore or permanently purge it anytime under <strong>Deleted POs</strong>.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTargetPo(null)}
                className="rounded-lg border border-border px-3 py-1.5 font-semibold hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingPo}
                onClick={() => void handleSoftDeletePo()}
                className="rounded-lg bg-rose-600 px-3.5 py-1.5 font-bold text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
              >
                {deletingPo ? 'Deleting...' : 'Delete PO'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Purge Confirmation Modal (Super Admin) */}
      {purgeTargetPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-md rounded-xl border border-rose-500/50 bg-card p-5 shadow-2xl space-y-3 text-xs">
            <h3 className="text-sm font-bold text-rose-600">Permanently Delete PO Forever?</h3>
            <p className="text-muted-foreground">
              This will permanently remove <strong>{purgeTargetPo.po_number}</strong> and its line items from Supabase. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPurgeTargetPo(null)}
                className="rounded-lg border border-border px-3 py-1.5 font-semibold hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingPo}
                onClick={() => void handlePurgePoForever()}
                className="rounded-lg bg-rose-700 px-3.5 py-1.5 font-bold text-white hover:bg-rose-800 cursor-pointer disabled:opacity-50"
              >
                {deletingPo ? 'Purging...' : 'Delete Forever'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stage Timeline Modal */}
      {timelinePo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-foreground">Stage Audit Trail — {timelinePo.po_number}</h3>
                <p className="text-[11px] text-muted-foreground">ALCOA+ immutable production log</p>
              </div>
              <button
                type="button"
                onClick={() => setTimelinePo(null)}
                className="rounded p-1 hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            {loadingLogs ? (
              <p className="text-xs text-muted-foreground py-4 text-center">Loading audit trail...</p>
            ) : timelineLogs.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">No stage transitions logged yet.</p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-border text-xs">
                {timelineLogs.map((log) => (
                  <div key={log.id} className="py-2.5 space-y-0.5">
                    <div className="font-bold text-foreground">
                      {log.from_stage ? `${log.from_stage} → ` : ''}{log.to_stage}
                    </div>
                    {log.note && <div className="text-[11px] text-muted-foreground">{log.note}</div>}
                    <div className="text-[10px] text-muted-foreground">
                      {log.changed_by_email || 'System'} · {new Date(log.changed_at).toLocaleString('en-IN')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
