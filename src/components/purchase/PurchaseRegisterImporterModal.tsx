import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  FileUp,
  Loader2,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { getEnterpriseSettings } from '../../lib/workspace';
import { fetchLiveProductsForSync } from '../../lib/purchaseInvoiceSync';
import {
  type ParsedPoMasterWorkbook,
  type ParsedRegisterPoRow,
  parsePoMasterExcelWorkbook,
} from '../../lib/poRegisterImport';
import type {
  CompanySnapshot,
  Manufacturer,
  ManufacturerSnapshot,
  PurchaseOrder,
} from '../../types/purchase';
import { PO_PRODUCTION_STAGES } from '../../utils/purchaseNormalization';

interface PurchaseRegisterImporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  manufacturers: Manufacturer[];
  existingOrders: PurchaseOrder[];
  onImported: () => void;
}

function normKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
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
  };
}

function buildMfgSnapshot(m: Manufacturer): ManufacturerSnapshot {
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

export const PurchaseRegisterImporterModal: React.FC<PurchaseRegisterImporterModalProps> = ({
  isOpen,
  onClose,
  manufacturers,
  existingOrders,
  onImported,
}) => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'upload' | 'preview' | 'done'>('upload');
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitProgress, setCommitProgress] = useState('');

  const [workbook, setWorkbook] = useState<ParsedPoMasterWorkbook | null>(null);
  const [poRows, setPoRows] = useState<ParsedRegisterPoRow[]>([]);
  const [importMfgsToggle, setImportMfgsToggle] = useState(true);
  // Maps raw fuzzy manufacturer name -> chosen existing manufacturer ID (or 'CREATE_NEW')
  const [aliasResolutions, setAliasResolutions] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<{
    poImported: number;
    activeCount: number;
    deliveredCount: number;
    cancelledCount: number;
    mfgCreated: number;
  } | null>(null);

  const fuzzyGroups = useMemo(() => {
    const map = new Map<string, { raw: string; candidateId: string; candidateName: string; count: number }>();
    for (const r of poRows) {
      if (!r.matchedManufacturerId && r.fuzzyCandidateId && r.fuzzyCandidateName) {
        const existing = map.get(r.manufacturerRaw);
        if (existing) existing.count += 1;
        else
          map.set(r.manufacturerRaw, {
            raw: r.manufacturerRaw,
            candidateId: r.fuzzyCandidateId,
            candidateName: r.fuzzyCandidateName,
            count: 1,
          });
      }
    }
    return Array.from(map.values());
  }, [poRows]);

  const stats = useMemo(() => {
    const newPos = poRows.filter((r) => !r.isExistingPo).length;
    const existingPos = poRows.filter((r) => r.isExistingPo).length;
    const warningRows = poRows.filter((r) => r.warnings.length > 0).length;
    const newMfgs = (workbook?.manufacturers || []).filter((m) => !m.matchedExistingId).length;
    return { newPos, existingPos, warningRows, newMfgs };
  }, [poRows, workbook]);

  if (!isOpen) return null;

  const handleClose = () => {
    setStep('upload');
    setWorkbook(null);
    setPoRows([]);
    setAliasResolutions({});
    setSummary(null);
    setCommitProgress('');
    onClose();
  };

  const handleFilePicked = async (file: File) => {
    setParsing(true);
    try {
      const liveProducts = await fetchLiveProductsForSync().catch(() => []);
      const parsed = await parsePoMasterExcelWorkbook(
        file,
        manufacturers,
        existingOrders,
        liveProducts,
      );
      if (parsed.poRows.length === 0 && parsed.manufacturers.length === 0) {
        addToast(
          'Could not locate PO Master or Manufacturer Directory rows in this workbook.',
          'error',
        );
        return;
      }

      // Default fuzzy matches to their suggested existing plant
      const defaults: Record<string, string> = {};
      for (const r of parsed.poRows) {
        if (!r.matchedManufacturerId && r.fuzzyCandidateId) {
          defaults[r.manufacturerRaw] = r.fuzzyCandidateId;
        }
      }

      setWorkbook(parsed);
      setPoRows(parsed.poRows);
      setAliasResolutions(defaults);
      setImportMfgsToggle(parsed.manufacturers.length > 0);
      setStep('preview');
      addToast(
        `Detected ${parsed.poRows.length} PO rows and ${parsed.manufacturers.length} directory plants.`,
        'success',
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to parse Excel register.', 'error');
    } finally {
      setParsing(false);
    }
  };

  const updatePreviewRow = (rowKey: string, patch: Partial<ParsedRegisterPoRow>) => {
    setPoRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)));
  };

  const handleCommitImport = async () => {
    if (!workbook) return;
    setCommitting(true);
    try {
      const mfgMap = new Map<string, Manufacturer>();
      for (const m of manufacturers) {
        mfgMap.set(normKey(m.manufacturer_name), m);
      }
      const mfgById = new Map<string, Manufacturer>();
      for (const m of manufacturers) {
        mfgById.set(m.id, m);
      }

      let mfgCreated = 0;

      // 1. Import missing manufacturers (and backfill blank contact fields on existing plants) from 5_Manufacturer_Directory
      if (importMfgsToggle && workbook.manufacturers.length > 0) {
        setCommitProgress(`Syncing manufacturers from ${workbook.mfgSheetName || 'directory'}...`);
        for (const dm of workbook.manufacturers) {
          const k = normKey(dm.name);
          const existingMfg = mfgMap.get(k);
          if (existingMfg) {
            const fillPatch: Record<string, any> = {};
            if (!existingMfg.contact_person && dm.contactPerson) {
              fillPatch.contact_person = dm.contactPerson;
            }
            if (!existingMfg.phone && dm.phone) {
              fillPatch.phone = dm.phone;
            }
            if (!existingMfg.secondary_contact && dm.alternatePhone) {
              fillPatch.secondary_contact = dm.alternatePhone;
            }
            if (!existingMfg.city && dm.city) {
              fillPatch.city = dm.city;
            }
            if (!existingMfg.state && dm.state) {
              fillPatch.state = dm.state;
            }
            if (!existingMfg.state_code && dm.stateCode) {
              fillPatch.state_code = dm.stateCode;
            }
            if (Object.keys(fillPatch).length > 0) {
              const { data: updatedMfg } = await supabase
                .from('manufacturers')
                .update(fillPatch)
                .eq('id', existingMfg.id)
                .select('*')
                .single();
              if (updatedMfg) {
                const m = updatedMfg as Manufacturer;
                mfgMap.set(k, m);
                mfgById.set(m.id, m);
              }
            }
            continue;
          }
          const { data: created, error } = await supabase
            .from('manufacturers')
            .insert({
              manufacturer_name: dm.name,
              contact_person: dm.contactPerson || null,
              phone: dm.phone || null,
              secondary_contact: dm.alternatePhone || null,
              city: dm.city || null,
              state: dm.state || null,
              state_code: dm.stateCode || null,
              segments: dm.segments,
              notes: dm.notes || null,
              is_active: true,
              created_by: user?.id ?? null,
            })
            .select('*')
            .single();
          if (!error && created) {
            const m = created as Manufacturer;
            mfgMap.set(k, m);
            mfgById.set(m.id, m);
            mfgCreated += 1;
          }
        }
      }

      // Helper to resolve or auto-create a PO's manufacturer
      const resolveManufacturerForRow = async (row: ParsedRegisterPoRow): Promise<Manufacturer> => {
        if (row.matchedManufacturerId && mfgById.has(row.matchedManufacturerId)) {
          return mfgById.get(row.matchedManufacturerId)!;
        }
        const aliasChoice = aliasResolutions[row.manufacturerRaw];
        if (aliasChoice && aliasChoice !== 'CREATE_NEW' && mfgById.has(aliasChoice)) {
          return mfgById.get(aliasChoice)!;
        }
        const k = normKey(row.manufacturerRaw);
        if (mfgMap.has(k)) return mfgMap.get(k)!;

        // Auto-create plant cleanly
        const { data: created, error } = await supabase
          .from('manufacturers')
          .insert({
            manufacturer_name: row.manufacturerRaw.trim() || 'Unknown Plant',
            is_active: true,
            segments: ['General (Tabs/Caps)'],
            created_by: user?.id ?? null,
          })
          .select('*')
          .single();
        if (error) throw error;
        const m = created as Manufacturer;
        mfgMap.set(k, m);
        mfgById.set(m.id, m);
        mfgCreated += 1;
        return m;
      };

      // 2. Commit POs cleanly (preserving uniqueness by po_number)
      const companySnapshot = buildCompanySnapshot();
      let poImported = 0;
      let activeCount = 0;
      let deliveredCount = 0;
      let cancelledCount = 0;

      // Group duplicate po_numbers within the Excel sheet if any
      const poGroups = new Map<string, ParsedRegisterPoRow[]>();
      for (const r of poRows) {
        const key = r.poNumber.trim().toLowerCase();
        const arr = poGroups.get(key) || [];
        arr.push(r);
        poGroups.set(key, arr);
      }

      const entries = Array.from(poGroups.values());
      for (let i = 0; i < entries.length; i++) {
        const group = entries[i];
        const head = group[0];
        setCommitProgress(`Importing PO ${i + 1} of ${entries.length}: ${head.poNumber}...`);

        const mfg = await resolveManufacturerForRow(head);
        const gstMode = mfg.state_code === '04' ? 'CGST_SGST' : 'IGST';

        const subtotal = Number(
          group.reduce((s, r) => s + r.qty * r.unitRate, 0).toFixed(2),
        );
        const totalTax = Number(
          group.reduce((s, r) => s + (r.qty * r.unitRate * r.gstPercent) / 100, 0).toFixed(2),
        );
        const grandTotal =
          group.length === 1 && head.grandTotal > 0
            ? head.grandTotal
            : Math.round(subtotal + totalTax);
        const isDelivered = head.productionStage === 'GRN Received in Marg';
        if (isDelivered) deliveredCount += 1;
        else if (head.productionStage === 'Cancelled') cancelledCount += 1;
        else activeCount += 1;

        const basePoPayload: Record<string, any> = {
          po_number: head.poNumber.trim(),
          po_date: head.poDate,
          manufacturer_id: mfg.id,
          order_type: head.orderType,
          regulatory_scope: 'Drug / Pharma',
          production_stage: head.productionStage,
          mail_confirmed: head.mailConfirmed,
          mail_confirmed_at: head.mailConfirmed ? new Date().toISOString() : null,
          expected_delivery_date: head.targetDate || null,
          delivered_at: isDelivered ? head.targetDate || head.poDate : null,
          coa_received: isDelivered,
          gst_mode: gstMode,
          subtotal,
          freight_charges: 0,
          freight_gst_percent: 5,
          cgst_total: gstMode === 'CGST_SGST' ? Number((totalTax / 2).toFixed(2)) : 0,
          sgst_total: gstMode === 'CGST_SGST' ? Number((totalTax / 2).toFixed(2)) : 0,
          igst_total: gstMode === 'IGST' ? totalTax : 0,
          round_off: Number((grandTotal - (subtotal + totalTax)).toFixed(2)),
          grand_total: grandTotal,
          advance_paid: head.advancePaid,
          payment_status: head.paymentStatus,
          special_instructions: head.remarks || null,
          company_snapshot: companySnapshot,
          manufacturer_snapshot: buildMfgSnapshot(mfg),
          updated_at: new Date().toISOString(),
        };

        const extPoPayload: Record<string, any> = {
          ...basePoPayload,
          entry_source: 'Excel Import',
          cylinder_inventory_note: head.cylinderNote || null,
        };

        let poId = head.existingPoId;
        if (poId) {
          let { error: updErr } = await supabase
            .from('purchase_orders')
            .update(extPoPayload)
            .eq('id', poId);
          if (updErr && /column .* does not exist/i.test(updErr.message || '')) {
            const retry = await supabase
              .from('purchase_orders')
              .update(basePoPayload)
              .eq('id', poId);
            updErr = retry.error;
          }
          if (updErr) throw updErr;

          // Replace items cleanly without duplicating — abort if delete fails
          const { error: delItemsErr } = await supabase
            .from('purchase_order_items')
            .delete()
            .eq('purchase_order_id', poId);
          if (delItemsErr) throw delItemsErr;
        } else {
          let { data: inserted, error: insErr } = await supabase
            .from('purchase_orders')
            .insert({ ...extPoPayload, created_by: user?.id ?? null })
            .select('id')
            .single();
          if (insErr && /column .* does not exist/i.test(insErr.message || '')) {
            const retry = await supabase
              .from('purchase_orders')
              .insert({ ...basePoPayload, created_by: user?.id ?? null })
              .select('id')
              .single();
            inserted = retry.data;
            insErr = retry.error;
          }
          if (insErr) throw insErr;
          poId = inserted!.id;

          await supabase.from('purchase_order_stage_logs').insert({
            purchase_order_id: poId,
            from_stage: null,
            to_stage: head.productionStage,
            note: `Imported from Excel Register (${workbook.poSheetName || 'PO Master'})`,
            changed_by: user?.id ?? null,
            changed_by_email: user?.email ?? null,
          });
        }

        const itemRows = group.map((r, idx) => {
          const taxable = Number((r.qty * r.unitRate).toFixed(2));
          const tax = Number(((taxable * r.gstPercent) / 100).toFixed(2));
          return {
            purchase_order_id: poId,
            line_no: idx + 1,
            brand_name: r.brandName,
            composition: r.composition || 'Not Specified (Legacy PO)',
            dosage_form: r.dosageForm || 'Tablet',
            packing: r.packing || '10*10',
            hsn_code: '3004',
            batch_qty: r.qty,
            qty_unit: 'Units',
            unit_rate: r.unitRate,
            gst_percent: r.gstPercent,
            taxable_amount: taxable,
            tax_amount: tax,
            line_total: Number((taxable + tax).toFixed(2)),
            mrp_printed: r.mrp,
          };
        });

        const { error: itemsErr } = await supabase.from('purchase_order_items').insert(itemRows);
        if (itemsErr) throw itemsErr;

        poImported += 1;
      }

      setSummary({ poImported, activeCount, deliveredCount, cancelledCount, mfgCreated });
      setStep('done');
      addToast(
        `Imported ${poImported} POs (${activeCount} Active, ${deliveredCount} Delivered, ${cancelledCount} Cancelled) and ${mfgCreated} Manufacturers — Dashboard Updated!`,
        'success',
      );
      onImported();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Excel import failed.', 'error');
    } finally {
      setCommitting(false);
      setCommitProgress('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 md:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-[1280px] rounded-2xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/40 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <FileSpreadsheet className="size-4" />
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-foreground">
                Historical PO Master Excel Importer
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-muted-foreground">
                Smart detection for <code className="font-mono">2_PO_Master_Register</code> &amp;{' '}
                <code className="font-mono">5_Manufacturer_Directory</code> with dry-run preview.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-muted cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Step 1: Upload */}
        {step === 'upload' && (
          <div className="p-8 space-y-5">
            <div
              onClick={() => fileRef.current?.click()}
              className="rounded-2xl border-2 border-dashed border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-12 text-center cursor-pointer hover:bg-emerald-50/80 transition-colors"
            >
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFilePicked(f);
                }}
              />
              {parsing ? (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="size-10 animate-spin text-emerald-600" />
                  <p className="text-sm font-bold text-slate-800 dark:text-foreground">
                    Scanning workbook sheets, aliases &amp; matching products...
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="flex size-14 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                    <FileUp className="size-7" />
                  </div>
                  <div>
                    <p className="text-sm font-extrabold text-slate-900 dark:text-foreground">
                      Upload PO Master Register (.xlsx / .xls / .csv)
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Directly supports <span className="font-semibold">Madrosc_Pharma_Procurement_Master_FINAL_v3.xlsx</span> and future PO registers.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white">
                    Choose Excel File <ArrowRight className="size-3.5" />
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 2: Preview & Alias Resolution */}
        {step === 'preview' && workbook && (
          <div className="max-h-[78vh] overflow-y-auto p-5 space-y-4">
            {/* Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/35 p-3">
                <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">New POs Ready</div>
                <div className="mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {stats.newPos}
                </div>
              </div>
              <div className="rounded-xl border border-blue-200 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/35 p-3">
                <div className="text-[11px] font-semibold text-blue-800 dark:text-blue-300">Existing POs to Update</div>
                <div className="mt-1 text-2xl font-extrabold text-blue-700 dark:text-blue-300 tabular-nums">
                  {stats.existingPos}
                </div>
              </div>
              <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/35 p-3">
                <div className="text-[11px] font-semibold text-indigo-800 dark:text-indigo-300">New Manufacturers</div>
                <div className="mt-1 text-2xl font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                  {stats.newMfgs}
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/35 p-3">
                <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">Warnings to Review</div>
                <div className="mt-1 text-2xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                  {stats.warningRows}
                </div>
              </div>
            </div>

            {workbook.manufacturers.length > 0 && (
              <label className="flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 dark:bg-indigo-950/20 px-4 py-2.5 text-xs font-bold text-indigo-900 dark:text-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importMfgsToggle}
                  onChange={(e) => setImportMfgsToggle(e.target.checked)}
                  className="size-4 accent-indigo-600"
                />
                <Building2 className="size-4" />
                Also import/update all manufacturers from <code className="font-mono">{workbook.mfgSheetName}</code> ({workbook.manufacturers.length} plants)
              </label>
            )}

            {/* Fuzzy Vendor Mapping Check */}
            {fuzzyGroups.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/25 p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="size-4" />
                  Vendor Mapping Check — Resolve fuzzy plant name matches
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {fuzzyGroups.map((g) => (
                    <div
                      key={g.raw}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white dark:bg-card px-3 py-2 text-xs"
                    >
                      <span>
                        <strong>{g.raw}</strong> ({g.count} PO{g.count === 1 ? '' : 's'})
                      </span>
                      <select
                        value={aliasResolutions[g.raw] || 'CREATE_NEW'}
                        onChange={(e) =>
                          setAliasResolutions((prev) => ({ ...prev, [g.raw]: e.target.value }))
                        }
                        className="rounded border border-slate-300 dark:border-border bg-background px-2 py-1 text-[11px] font-semibold"
                      >
                        <option value={g.candidateId}>Map to existing: {g.candidateName}</option>
                        <option value="CREATE_NEW">Create as new plant: {g.raw}</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Preview Table */}
            <div className="relative overflow-x-auto rounded-xl border border-slate-200 dark:border-border">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
                  <tr>
                    <th className="px-2 py-2">PO Ref</th>
                    <th className="px-2 py-2">Date</th>
                    <th className="px-2 py-2">Brand &amp; Comp.</th>
                    <th className="px-2 py-2">Manufacturer</th>
                    <th className="px-2 py-2">Stage</th>
                    <th className="px-2 py-2 text-right tabular-nums">Qty</th>
                    <th className="px-2 py-2 text-right tabular-nums">Rate</th>
                    <th className="px-2 py-2 text-right tabular-nums">Total</th>
                    <th className="px-2 py-2">Payment</th>
                    <th className="px-2 py-2">Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-border">
                  {poRows.map((r) => (
                    <tr
                      key={r.rowKey}
                      className={r.warnings.length > 0 ? 'bg-amber-50/40 dark:bg-amber-950/15' : ''}
                    >
                      <td className="px-2.5 py-2 font-bold tabular-nums whitespace-nowrap">
                        {r.poNumber}
                        {r.isExistingPo && (
                          <span className="ml-1 rounded bg-blue-100 px-1 py-0.5 text-[8.5px] font-bold text-blue-700">
                            UPD
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2 tabular-nums whitespace-nowrap">{r.poDate}</td>
                      <td className="px-2 py-2 max-w-[190px]">
                        <div className="font-bold truncate">{r.brandName}</div>
                        <div className="text-[9.5px] text-slate-500 truncate">{r.composition}</div>
                      </td>
                      <td className="px-2 py-2 max-w-[150px] truncate">{r.manufacturerRaw}</td>
                      <td className="px-2 py-2">
                        <select
                          value={r.productionStage}
                          onChange={(e) =>
                            updatePreviewRow(r.rowKey, { productionStage: e.target.value })
                          }
                          className="rounded border border-slate-300 dark:border-border bg-background px-1.5 py-0.5 text-[10px] font-semibold"
                        >
                          {PO_PRODUCTION_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.qty}</td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={r.unitRate}
                          onChange={(e) =>
                            updatePreviewRow(r.rowKey, { unitRate: Number(e.target.value) || 0 })
                          }
                          className="w-18 rounded border border-slate-300 dark:border-border bg-background px-1 py-0.5 text-right text-[10px] tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2 text-right font-bold tabular-nums whitespace-nowrap">
                        {formatINR(r.grandTotal)}
                      </td>
                      <td className="px-2 py-2 text-[10px] font-semibold whitespace-nowrap">
                        {r.paymentStatus}
                      </td>
                      <td className="px-2 py-2 text-[9.5px] text-amber-800 max-w-[180px]">
                        {r.warnings.join('; ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-border pt-3">
              <div className="text-xs text-slate-600">
                {commitProgress ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700">
                    <Loader2 className="size-3.5 animate-spin" /> {commitProgress}
                  </span>
                ) : (
                  <span>Safe idempotent commit: existing PO Ref # rows are updated without duplicating items.</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={committing}
                  onClick={() => setStep('upload')}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={committing}
                  onClick={() => void handleCommitImport()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                >
                  {committing ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="size-3.5" />
                  )}
                  Commit Import ({poRows.length} POs)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Done */}
        {step === 'done' && summary && (
          <div className="p-10 text-center space-y-4">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="size-8" />
            </div>
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-foreground">
              Imported {summary.poImported} POs ({summary.activeCount} Active, {summary.deliveredCount} Delivered, {summary.cancelledCount} Cancelled) and {summary.mfgCreated} Manufacturers — Dashboard Updated!
            </h3>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg bg-[#0F172A] px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
            >
              View Live Control Tower
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
