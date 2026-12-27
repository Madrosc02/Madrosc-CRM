import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  FilePlus2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { getEnterpriseSettings } from '../../lib/workspace';
import { useCanonicalProducts } from '../../hooks/useCanonicalProducts';
import { PharmaSearchCombobox, type PharmaSearchOption } from '../common/PharmaSearchCombobox';
import type {
  CompanySnapshot,
  Manufacturer,
  ManufacturerApprovalWithVendor,
  ManufacturerSnapshot,
  PurchaseGstMode,
  PurchaseOrder,
  PurchaseOrderType,
  PurchasePaymentStatus,
} from '../../types/purchase';
import {
  buildLocalPoNumber,
  computePaymentStatus,
  GST_SLABS,
  PO_PRODUCTION_STAGES,
} from '../../utils/purchaseNormalization';

interface ManualPoModalProps {
  isOpen: boolean;
  onClose: () => void;
  manufacturers: Manufacturer[];
  approvals?: ManufacturerApprovalWithVendor[];
  existingOrders: PurchaseOrder[];
  onSaved: () => void;
  onQuickAddManufacturer: () => void;
  newlyCreatedManufacturerId?: string | null;
}

interface ManualLineRow {
  id: string;
  brandName: string;
  composition: string;
  dosageForm: string;
  packing: string;
  hsnCode: string;
  qty: string;
  unitRate: string;
  mrp: string;
  gstPercent: number;
}

function makeEmptyRow(): ManualLineRow {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    brandName: '',
    composition: '',
    dosageForm: 'Tablet',
    packing: '10*10 Alu-Alu',
    hsnCode: '3004',
    qty: '500',
    unitRate: '',
    mrp: '',
    gstPercent: 5,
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

export const ManualPoModal: React.FC<ManualPoModalProps> = ({
  isOpen,
  onClose,
  manufacturers,
  approvals = [],
  existingOrders,
  onSaved,
  onQuickAddManufacturer,
  newlyCreatedManufacturerId,
}) => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const { products: canonicalProducts } = useCanonicalProducts();

  const [poNumber, setPoNumber] = useState('');
  const [poDate, setPoDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manufacturerId, setManufacturerId] = useState('');
  const [mfgSearch, setMfgSearch] = useState('');
  const [orderType, setOrderType] = useState<PurchaseOrderType>('Repeat Order');
  const [productionStage, setProductionStage] = useState<string>('PO Issued');
  const [mailConfirmed, setMailConfirmed] = useState(false);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [gstMode, setGstMode] = useState<PurchaseGstMode>('IGST');
  const [paymentStatus, setPaymentStatus] = useState<PurchasePaymentStatus>('Unpaid');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [cylinderNote, setCylinderNote] = useState('No');
  const [remarks, setRemarks] = useState('');
  const [rows, setRows] = useState<ManualLineRow[]>([makeEmptyRow()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setPoNumber('');
    setPoDate(new Date().toISOString().slice(0, 10));
    setManufacturerId('');
    setMfgSearch('');
    setOrderType('Repeat Order');
    setProductionStage('PO Issued');
    setMailConfirmed(false);
    setExpectedDeliveryDate('');
    setGstMode('IGST');
    setPaymentStatus('Unpaid');
    setAdvancePaid('0');
    setCylinderNote('No');
    setRemarks('');
    setRows([makeEmptyRow()]);
  }, [isOpen]);

  useEffect(() => {
    if (newlyCreatedManufacturerId && isOpen) {
      setManufacturerId(newlyCreatedManufacturerId);
    }
  }, [newlyCreatedManufacturerId, isOpen]);

  const selectedManufacturer = useMemo(
    () => manufacturers.find((m) => m.id === manufacturerId) || null,
    [manufacturers, manufacturerId],
  );

  useEffect(() => {
    if (!selectedManufacturer) return;
    setGstMode(selectedManufacturer.state_code === '04' ? 'CGST_SGST' : 'IGST');
  }, [selectedManufacturer]);

  const filteredManufacturers = useMemo(() => {
    const q = mfgSearch.trim().toLowerCase();
    return manufacturers.filter((m) => {
      if (!m.is_active) return false;
      if (!q) return true;
      return `${m.manufacturer_name} ${m.city || ''} ${m.state || ''}`.toLowerCase().includes(q);
    });
  }, [manufacturers, mfgSearch]);

  const productOptions: PharmaSearchOption[] = useMemo(
    () =>
      canonicalProducts.map((p) => ({
        id: p.id,
        group: p.segment || 'Products',
        label: p.brandName,
        sublabel: `${p.composition || ''}${p.packing ? ` · ${p.packing}` : ''}`,
        badge: p.mrp ? `MRP ₹${p.mrp}` : undefined,
        badgeTone: 'blue' as const,
        searchText: `${p.brandName} ${p.composition || ''} ${p.segment || ''}`,
        value: p.brandName,
      })),
    [canonicalProducts],
  );

  const compositionOptions: PharmaSearchOption[] = useMemo(() => {
    const sorted = manufacturerId
      ? [
          ...approvals.filter((a) => a.manufacturer_id === manufacturerId),
          ...approvals.filter((a) => a.manufacturer_id !== manufacturerId),
        ]
      : approvals;
    return sorted.map((a) => {
      const isSelectedMfg = Boolean(manufacturerId) && a.manufacturer_id === manufacturerId;
      const mfgName = a.manufacturer?.manufacturer_name || '';
      return {
        id: `appr-${a.id}`,
        group: isSelectedMfg
          ? `Approved by ${mfgName || 'Selected Plant'}`
          : 'Approved Compositions (auto-selects plant)',
        label: a.raw_composition,
        sublabel: [
          mfgName,
          a.packing || a.dosage_form || '',
          a.moq ? `MOQ ${a.moq}` : '',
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

  const totals = useMemo(() => {
    let subtotal = 0;
    let totalTax = 0;
    for (const r of rows) {
      const q = Math.max(0, Number(r.qty) || 0);
      const rate = Math.max(0, Number(r.unitRate) || 0);
      const base = q * rate;
      const tax = (base * (Number(r.gstPercent) || 0)) / 100;
      subtotal += base;
      totalTax += tax;
    }
    const rawGrand = subtotal + totalTax;
    const grandTotal = Math.round(rawGrand);
    const roundOff = Number((grandTotal - rawGrand).toFixed(2));
    const cgst = gstMode === 'CGST_SGST' ? Number((totalTax / 2).toFixed(2)) : 0;
    const sgst = gstMode === 'CGST_SGST' ? Number((totalTax / 2).toFixed(2)) : 0;
    const igst = gstMode === 'IGST' ? Number(totalTax.toFixed(2)) : 0;
    return {
      subtotal: Number(subtotal.toFixed(2)),
      totalTax: Number(totalTax.toFixed(2)),
      cgst,
      sgst,
      igst,
      roundOff,
      grandTotal,
    };
  }, [rows, gstMode]);

  if (!isOpen) return null;

  const handleAutoGeneratePoNo = async () => {
    try {
      const { data, error } = await supabase.rpc('next_madrosc_po_number');
      if (!error && typeof data === 'string' && data.trim()) {
        setPoNumber(data.trim());
        return;
      }
    } catch {
      // fallback to local FY number
    }
    const existing = existingOrders.map((o) => o.po_number);
    setPoNumber(buildLocalPoNumber(existing));
  };

  const updateRow = (id: string, patch: Partial<ManualLineRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleSelectCatalogProduct = (rowId: string, optionId: string) => {
    const prod = canonicalProducts.find((p) => p.id === optionId);
    if (!prod) return;
    updateRow(rowId, {
      brandName: prod.brandName,
      composition: prod.composition || '',
      packing: prod.packing || '10*10 Alu-Alu',
      hsnCode: prod.hsnCode || '3004',
      mrp: prod.mrp ? String(prod.mrp) : '',
      gstPercent: prod.gstPercentage ?? 5,
    });
  };

  const handleSelectApprovalComposition = (rowId: string, opt: PharmaSearchOption) => {
    const appr = opt.payload as ManufacturerApprovalWithVendor | undefined;
    if (!appr) return;
    if (!manufacturerId && appr.manufacturer_id) {
      setManufacturerId(appr.manufacturer_id);
    }
    updateRow(rowId, {
      composition: appr.raw_composition,
      dosageForm: appr.dosage_form || 'Tablet',
      packing: appr.packing || '10*10 Alu-Alu',
      hsnCode: appr.hsn_code || '3004',
      qty: appr.moq ? String(appr.moq) : '500',
      unitRate: appr.quoted_rate ? String(appr.quoted_rate) : '',
      gstPercent:
        appr.gst_percent !== null && appr.gst_percent !== undefined
          ? Number(appr.gst_percent)
          : 5,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPoNo = poNumber.trim();
    if (!cleanPoNo) {
      addToast('Enter a PO Ref # or click Auto-Generate.', 'error');
      return;
    }
    if (!selectedManufacturer) {
      addToast('Please select a manufacturer.', 'error');
      return;
    }

    const dup = existingOrders.find(
      (o) => !o.deleted_at && o.po_number.trim().toLowerCase() === cleanPoNo.toLowerCase(),
    );
    if (dup) {
      addToast(`PO Ref # "${cleanPoNo}" already exists. Please use a unique PO #.`, 'error');
      return;
    }

    const validRows = rows.filter((r) => r.brandName.trim() !== '');
    if (validRows.length === 0) {
      addToast('Add at least one line item with a Brand Name.', 'error');
      return;
    }

    setSaving(true);
    try {
      const advVal = Math.max(0, Number(advancePaid) || 0);
      const effectivePaymentStatus =
        paymentStatus === 'Fully Paid'
          ? 'Fully Paid'
          : paymentStatus || computePaymentStatus(totals.grandTotal, advVal);
      const effectiveAdvance =
        effectivePaymentStatus === 'Fully Paid' && advVal === 0
          ? totals.grandTotal
          : advVal;

      const isDelivered = productionStage === 'GRN Received in Marg';
      const basePayload: Record<string, any> = {
        po_number: cleanPoNo,
        po_date: poDate,
        manufacturer_id: selectedManufacturer.id,
        order_type: orderType,
        regulatory_scope: 'Drug / Pharma',
        production_stage: productionStage,
        mail_confirmed: mailConfirmed || productionStage === 'Confirmed on Mail',
        mail_confirmed_at:
          mailConfirmed || productionStage === 'Confirmed on Mail'
            ? new Date().toISOString()
            : null,
        expected_delivery_date: expectedDeliveryDate || null,
        delivered_at: isDelivered ? poDate : null,
        coa_received: isDelivered,
        gst_mode: gstMode,
        subtotal: totals.subtotal,
        freight_charges: 0,
        freight_gst_percent: 5,
        cgst_total: totals.cgst,
        sgst_total: totals.sgst,
        igst_total: totals.igst,
        round_off: totals.roundOff,
        grand_total: totals.grandTotal,
        payment_terms: selectedManufacturer.payment_terms || null,
        special_instructions: remarks.trim() || null,
        advance_paid: effectiveAdvance,
        payment_status: effectivePaymentStatus,
        company_snapshot: buildCompanySnapshot(),
        manufacturer_snapshot: buildManufacturerSnapshot(selectedManufacturer),
        created_by: user?.id ?? null,
      };

      const extendedPayload: Record<string, any> = {
        ...basePayload,
        entry_source: 'Manual Entry',
        cylinder_inventory_note:
          cylinderNote.trim() && cylinderNote.trim().toLowerCase() !== 'no'
            ? cylinderNote.trim()
            : null,
      };

      let { data: savedPo, error: poErr } = await supabase
        .from('purchase_orders')
        .insert(extendedPayload)
        .select('*')
        .single();

      if (poErr && /column .* does not exist/i.test(poErr.message || '')) {
        // Fallback cleanly if Phase 7E SQL migration hasn't been executed yet
        const retry = await supabase
          .from('purchase_orders')
          .insert(basePayload)
          .select('*')
          .single();
        savedPo = retry.data;
        poErr = retry.error;
      }

      if (poErr) throw poErr;

      const itemRows = validRows.map((r, idx) => {
        const qty = Math.max(0, Number(r.qty) || 0);
        const rate = Math.max(0, Number(r.unitRate) || 0);
        const gst = Number(r.gstPercent) || 0;
        const taxable = Number((qty * rate).toFixed(2));
        const tax = Number(((taxable * gst) / 100).toFixed(2));
        return {
          purchase_order_id: savedPo.id,
          line_no: idx + 1,
          brand_name: r.brandName.trim(),
          composition: r.composition.trim() || 'Not Specified (Manual Entry)',
          dosage_form: r.dosageForm || 'Tablet',
          packing: r.packing.trim() || '10*10',
          hsn_code: r.hsnCode.trim() || '3004',
          batch_qty: qty,
          qty_unit: 'Units',
          unit_rate: rate,
          gst_percent: gst,
          taxable_amount: taxable,
          tax_amount: tax,
          line_total: Number((taxable + tax).toFixed(2)),
          mrp_printed: r.mrp.trim() ? Number(r.mrp) : null,
        };
      });

      const { error: itemsErr } = await supabase.from('purchase_order_items').insert(itemRows);
      if (itemsErr) throw itemsErr;

      await supabase.from('purchase_order_stage_logs').insert({
        purchase_order_id: savedPo.id,
        from_stage: null,
        to_stage: productionStage,
        note: `Manual PO logged (${orderType})${remarks.trim() ? ` · ${remarks.trim()}` : ''}`,
        changed_by: user?.id ?? null,
        changed_by_email: user?.email ?? null,
      });

      addToast(`Logged Manual PO ${cleanPoNo}!`, 'success');
      onSaved();
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to log Manual PO.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 backdrop-blur-sm p-3 md:p-6"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="relative w-full max-w-5xl rounded-2xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-2xl overflow-hidden my-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/40 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-blue-600 text-white">
              <FilePlus2 className="size-4" />
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-foreground">
                Quick Manual PO Entry
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-muted-foreground">
                Fast logging for existing, verbal, WhatsApp, or backdated POs without generating a PDF.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-muted cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="max-h-[78vh] overflow-y-auto p-5 space-y-4">
          {/* Header Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                PO Ref # *
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  required
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="e.g. PO-060"
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs font-bold tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => void handleAutoGeneratePoNo()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-border bg-slate-50 hover:bg-slate-100 dark:bg-muted px-2 py-1.5 text-[10px] font-bold text-slate-700 dark:text-foreground cursor-pointer whitespace-nowrap"
                  title="Auto-generate next MDR-PO number"
                >
                  <Sparkles className="size-3" /> Auto
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Order Placed Date *
              </label>
              <input
                type="date"
                required
                value={poDate}
                onChange={(e) => setPoDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Order Type
              </label>
              <select
                value={orderType}
                onChange={(e) => setOrderType(e.target.value as PurchaseOrderType)}
                className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="Repeat Order">Repeat Order</option>
                <option value="New Order">New Order</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Production Stage
              </label>
              <select
                value={productionStage}
                onChange={(e) => setProductionStage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs font-semibold"
              >
                {PO_PRODUCTION_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Manufacturer Picker + Target Date */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-6 space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Manufacturer *
                </label>
                <button
                  type="button"
                  onClick={onQuickAddManufacturer}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:underline cursor-pointer"
                >
                  <Building2 className="size-3" /> + Quick Add Manufacturer
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={mfgSearch}
                  onChange={(e) => setMfgSearch(e.target.value)}
                  placeholder="Filter plant..."
                  className="w-32 rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1.5 text-xs"
                />
                <select
                  required
                  value={manufacturerId}
                  onChange={(e) => setManufacturerId(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="">Select Manufacturer...</option>
                  {filteredManufacturers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.manufacturer_name}
                      {m.state ? ` (${m.state})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="lg:col-span-3">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Expected Delivery / Target Date
              </label>
              <input
                type="date"
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="lg:col-span-3 flex items-center justify-between gap-2 pb-1">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={mailConfirmed}
                  onChange={(e) => setMailConfirmed(e.target.checked)}
                  className="size-4 accent-blue-600"
                />
                Mail Confirmed
              </label>
              <select
                value={gstMode}
                onChange={(e) => setGstMode(e.target.value as PurchaseGstMode)}
                className="rounded-lg border border-slate-300 dark:border-border bg-background px-2 py-1 text-[11px] font-bold"
              >
                <option value="IGST">IGST</option>
                <option value="CGST_SGST">CGST+SGST</option>
              </select>
            </div>
          </div>

          {/* Payment & Cylinder Block */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border border-slate-200 dark:border-border bg-slate-50/70 dark:bg-muted/30 p-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Payment Status
              </label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PurchasePaymentStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2 py-1.5 text-xs font-semibold"
              >
                <option value="Unpaid">Unpaid</option>
                <option value="Advance Paid">Advance Paid</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Fully Paid">Fully Paid</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Advance Paid (₹)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={advancePaid}
                onChange={(e) => setAdvancePaid(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2.5 py-1.5 text-xs font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Cylinder / Inventory Charges
              </label>
              <input
                type="text"
                value={cylinderNote}
                onChange={(e) => setCylinderNote(e.target.value)}
                placeholder="No / Cyl: YES / Cyl: ₹3,000"
                className="w-full rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Remarks &amp; Payment Notes
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="e.g. Verbal order via WhatsApp..."
                className="w-full rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-foreground">
                Order Line Items ({rows.length})
              </h3>
              <button
                type="button"
                onClick={() => setRows((prev) => [...prev, makeEmptyRow()])}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="size-3" /> Add Item Row
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-border">
              <table className="w-full min-w-[900px] text-left text-[11px]">
                <thead className="bg-slate-100 dark:bg-muted text-[10px] font-bold uppercase text-slate-600 dark:text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 w-48">Brand Name * (Catalog lookup)</th>
                    <th className="px-2 py-2 w-40">Composition (optional)</th>
                    <th className="px-2 py-2 w-24">Dosage Form</th>
                    <th className="px-2 py-2 w-28">Packing</th>
                    <th className="px-2 py-2 w-18 text-right">Qty *</th>
                    <th className="px-2 py-2 w-22 text-right">Rate (₹) *</th>
                    <th className="px-2 py-2 w-18 text-right">MRP (₹)</th>
                    <th className="px-2 py-2 w-16 text-right">GST %</th>
                    <th className="px-2 py-2 w-24 text-right">Total (₹)</th>
                    <th className="px-1 py-2 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-border">
                  {rows.map((r) => {
                    const q = Math.max(0, Number(r.qty) || 0);
                    const rate = Math.max(0, Number(r.unitRate) || 0);
                    const lineTotal = q * rate * (1 + (Number(r.gstPercent) || 0) / 100);
                    return (
                      <tr key={r.id}>
                        <td className="px-2 py-1.5 align-top space-y-1">
                          {productOptions.length > 0 ? (
                            <PharmaSearchCombobox
                              hideIcon
                              options={productOptions}
                              value={r.brandName}
                              onChange={(val) => updateRow(r.id, { brandName: val })}
                              onSelect={(opt) => handleSelectCatalogProduct(r.id, opt.id)}
                              placeholder="Type brand or pick catalog..."
                              inputClassName="w-full rounded border border-slate-300 dark:border-border bg-background px-1.5 py-1 text-[11px] font-semibold"
                            />
                          ) : (
                            <input
                              type="text"
                              required
                              value={r.brandName}
                              onChange={(e) => updateRow(r.id, { brandName: e.target.value })}
                              placeholder="Type brand name..."
                              className="w-full rounded border border-slate-300 dark:border-border bg-background px-1.5 py-1 text-[11px] font-semibold"
                            />
                          )}
                        </td>
                        <td className="px-2 py-1.5 align-top">
                          {compositionOptions.length > 0 ? (
                            <PharmaSearchCombobox
                              hideIcon
                              options={compositionOptions}
                              value={r.composition}
                              onChange={(val) => updateRow(r.id, { composition: val })}
                              onSelect={(opt) => handleSelectApprovalComposition(r.id, opt)}
                              placeholder="Type salt initials (e.g. cef, acec)..."
                              inputClassName="w-full rounded border border-slate-300 dark:border-border bg-background px-1.5 py-1 text-[11px]"
                            />
                          ) : (
                            <input
                              type="text"
                              value={r.composition}
                              onChange={(e) => updateRow(r.id, { composition: e.target.value })}
                              placeholder="Optional salt..."
                              className="w-full rounded border border-slate-300 dark:border-border bg-background px-1.5 py-1 text-[11px]"
                            />
                          )}
                        </td>
                        <td className="px-2 py-1.5 align-top">
                          <select
                            value={r.dosageForm}
                            onChange={(e) => updateRow(r.id, { dosageForm: e.target.value })}
                            className="w-full rounded border border-slate-300 dark:border-border bg-background px-1 py-1 text-[11px]"
                          >
                            <option value="Tablet">Tablet</option>
                            <option value="Capsule">Capsule</option>
                            <option value="Syrup">Syrup</option>
                            <option value="Injection">Injection</option>
                            <option value="Ointment / Gel">Ointment / Gel</option>
                            <option value="Softgel">Softgel</option>
                            <option value="Powder / Sachet">Powder / Sachet</option>
                            <option value="Drops">Drops</option>
                          </select>
                        </td>
                        <td className="px-2 py-1.5 align-top">
                          <input
                            type="text"
                            value={r.packing}
                            onChange={(e) => updateRow(r.id, { packing: e.target.value })}
                            className="w-full rounded border border-slate-300 dark:border-border bg-background px-1.5 py-1 text-[11px]"
                          />
                        </td>
                        <td className="px-2 py-1.5 align-top">
                          <input
                            type="number"
                            min={0}
                            required
                            value={r.qty}
                            onChange={(e) => updateRow(r.id, { qty: e.target.value })}
                            className="w-full rounded border border-slate-300 dark:border-border bg-background px-1.5 py-1 text-right text-[11px] tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-1.5 align-top">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            required
                            value={r.unitRate}
                            onChange={(e) => updateRow(r.id, { unitRate: e.target.value })}
                            className="w-full rounded border border-slate-300 dark:border-border bg-background px-1.5 py-1 text-right text-[11px] tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-1.5 align-top">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={r.mrp}
                            onChange={(e) => updateRow(r.id, { mrp: e.target.value })}
                            className="w-full rounded border border-slate-300 dark:border-border bg-background px-1.5 py-1 text-right text-[11px] tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-1.5 align-top">
                          <select
                            value={r.gstPercent}
                            onChange={(e) =>
                              updateRow(r.id, { gstPercent: Number(e.target.value) })
                            }
                            className="w-full rounded border border-slate-300 dark:border-border bg-background px-1 py-1 text-right text-[11px]"
                          >
                            {GST_SLABS.map((g) => (
                              <option key={g} value={g}>
                                {g}%
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5 align-top text-right font-bold tabular-nums whitespace-nowrap">
                          {formatINR(lineTotal)}
                        </td>
                        <td className="px-1 py-1.5 align-top text-center">
                          {rows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/30 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <span className="text-slate-600">
              Base: <strong className="text-slate-900 dark:text-foreground">{formatINR(totals.subtotal)}</strong>
            </span>
            <span className="text-slate-600">
              GST ({gstMode === 'CGST_SGST' ? 'CGST+SGST' : 'IGST'}):{' '}
              <strong className="text-slate-900 dark:text-foreground">{formatINR(totals.totalTax)}</strong>
            </span>
            <span className="text-sm font-extrabold text-[#0F172A] dark:text-foreground">
              Total: {formatINR(totals.grandTotal)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-primary px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <FilePlus2 className="size-3.5" />}
              Save Manual PO
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
