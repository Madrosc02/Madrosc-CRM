import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type {
  Manufacturer,
  ManufacturerApprovalWithVendor,
  PurchaseColumnMap,
  PurchaseMappingFieldKey,
} from '../../types/purchase';
import {
  APPROVAL_TYPES,
  autoMapExcelHeaders,
  buildDedupeFingerprint,
  getGstStateCode,
  MANUFACTURING_SEGMENTS,
  normalizeComposition,
  parseNumericValue,
  PURCHASE_MAPPING_FIELDS,
  REGULATORY_CATEGORIES,
} from '../../utils/purchaseNormalization';
import {
  type DetectedHeaderMetadata,
  downloadApprovalTemplateXlsx,
  parseCityAndStateFromHeader,
  parseSheetWithTopHeaderDetection,
} from '../../utils/purchaseExcelTemplate';

interface ExcelApprovalUploaderTabProps {
  manufacturers: Manufacturer[];
  existingApprovals: ManufacturerApprovalWithVendor[];
  preselectedManufacturerId?: string;
  onQuickAddManufacturer: () => void;
  onUploadComplete: () => void;
  onJumpToSearch: (manufacturerId: string) => void;
}

type RowClassification = 'new' | 'update' | 'duplicate' | 'invalid';

interface ParsedPreviewRow {
  rowNum: number;
  classification: RowClassification;
  reason?: string;
  rawComposition: string;
  normalizedComposition: string;
  dosageForm: string | null;
  segment: string | null;
  regulatoryCategory: string;
  approvalType: string;
  hsnCode: string;
  packing: string | null;
  quotedRate: number | null;
  rateUnit: string;
  moq: number | null;
  gstPercent: number;
  notes: string | null;
  dedupeFingerprint: string;
}

const BATCH_SIZE = 200;

export const ExcelApprovalUploaderTab: React.FC<ExcelApprovalUploaderTabProps> = ({
  manufacturers,
  existingApprovals,
  preselectedManufacturerId,
  onQuickAddManufacturer,
  onUploadComplete,
  onJumpToSearch,
}) => {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [manufacturerId, setManufacturerId] = useState<string>(preselectedManufacturerId || '');
  const [fileName, setFileName] = useState('');
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [columnMap, setColumnMap] = useState<PurchaseColumnMap>({});
  const [rememberMapping, setRememberMapping] = useState(true);
  const [fallbackSegment, setFallbackSegment] = useState('General (Tabs/Caps)');
  const [fallbackApprovalType, setFallbackApprovalType] = useState('State FDA');
  const [fallbackRegCategory, setFallbackRegCategory] = useState('Drug / Pharma');
  const [isCommitting, setIsCommitting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [detectedMeta, setDetectedMeta] = useState<DetectedHeaderMetadata | null>(null);
  const [autoCreatingMfg, setAutoCreatingMfg] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [qaName, setQaName] = useState('');
  const [qaCity, setQaCity] = useState('');
  const [qaState, setQaState] = useState('');
  const [qaGstin, setQaGstin] = useState('');
  const [qaLicense, setQaLicense] = useState('');
  const [qaSegment, setQaSegment] = useState('General (Tabs/Caps)');
  const [commitSummary, setCommitSummary] = useState<{
    newCount: number;
    updatedCount: number;
    skippedDuplicates: number;
    skippedInvalid: number;
  } | null>(null);

  useEffect(() => {
    if (preselectedManufacturerId) {
      setManufacturerId(preselectedManufacturerId);
    }
  }, [preselectedManufacturerId]);

  const loadSheetData = async (wb: XLSX.WorkBook, sheetName: string, mfgId: string) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const parsed = parseSheetWithTopHeaderDetection(ws);
    if (parsed.rows.length === 0) {
      setHeaders([]);
      setRawRows([]);
      setDetectedMeta(parsed.metadata.detected ? parsed.metadata : null);
      addToast('Selected worksheet appears empty (or only contains the example row).', 'info');
      return;
    }

    setHeaders(parsed.headers);
    setRawRows(parsed.rows);
    setDetectedMeta(parsed.metadata.detected ? parsed.metadata : null);

    let resolvedMfgId = mfgId;
    if (parsed.metadata.detected) {
      if (parsed.metadata.defaultSegment && MANUFACTURING_SEGMENTS.includes(parsed.metadata.defaultSegment)) {
        setFallbackSegment(parsed.metadata.defaultSegment);
      }
      if (parsed.metadata.manufacturerName) {
        const needle = parsed.metadata.manufacturerName.trim().toLowerCase();
        const exact = manufacturers.find(
          (m) => m.manufacturer_name.trim().toLowerCase() === needle,
        );
        if (exact) {
          resolvedMfgId = exact.id;
          setManufacturerId(exact.id);
          addToast(`Detected Manufacturer from Sheet Header: ${exact.manufacturer_name}`, 'success');
        }
      }
    }

    // Check saved column layout for this manufacturer
    let savedMap: PurchaseColumnMap | null = null;
    if (resolvedMfgId) {
      try {
        const { data } = await supabase
          .from('purchase_upload_mappings')
          .select('column_map')
          .eq('manufacturer_id', resolvedMfgId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data?.column_map && typeof data.column_map === 'object') {
          savedMap = data.column_map as PurchaseColumnMap;
        }
      } catch {
        // Ignore if table not yet migrated
      }
    }
    setColumnMap(autoMapExcelHeaders(parsed.headers, savedMap));
  };

  const openQuickAddPreFilled = () => {
    const loc = parseCityAndStateFromHeader(detectedMeta?.plantCityState || '');
    setQaName(detectedMeta?.manufacturerName || '');
    setQaCity(loc.city || '');
    setQaState(loc.state || 'Himachal Pradesh');
    setQaGstin(detectedMeta?.gstin || '');
    setQaLicense(detectedMeta?.mfgLicenseNo || '');
    setQaSegment(detectedMeta?.defaultSegment || fallbackSegment || 'General (Tabs/Caps)');
    setQuickAddOpen(true);
  };

  const handleQuickAddSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = qaName.trim();
    if (!cleanName) {
      addToast('Manufacturer name is required.', 'error');
      return;
    }
    setAutoCreatingMfg(true);
    try {
      const stateVal = qaState.trim() || null;
      const stateCode = stateVal ? getGstStateCode(stateVal) || null : null;
      const { data, error } = await supabase
        .from('manufacturers')
        .insert({
          manufacturer_name: cleanName,
          city: qaCity.trim() || null,
          state: stateVal,
          state_code: stateCode,
          gstin: qaGstin.trim().toUpperCase() || null,
          mfg_license_no: qaLicense.trim() || null,
          segments: qaSegment ? [qaSegment] : [],
          is_active: true,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      if (data?.id) {
        setManufacturerId(data.id);
        setQuickAddOpen(false);
        addToast(`Added "${data.manufacturer_name}" and linked to this upload.`, 'success');
        onUploadComplete();
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to create manufacturer.', 'error');
    } finally {
      setAutoCreatingMfg(false);
    }
  };

  const handleAutoCreateManufacturer = async () => {
    if (!detectedMeta?.manufacturerName) return;
    setAutoCreatingMfg(true);
    try {
      const loc = parseCityAndStateFromHeader(detectedMeta.plantCityState || '');
      const stateCode = loc.state ? getGstStateCode(loc.state) || null : null;
      const { data, error } = await supabase
        .from('manufacturers')
        .insert({
          manufacturer_name: detectedMeta.manufacturerName.trim(),
          city: loc.city,
          state: loc.state,
          state_code: stateCode,
          gstin: detectedMeta.gstin || null,
          mfg_license_no: detectedMeta.mfgLicenseNo || null,
          segments: detectedMeta.defaultSegment ? [detectedMeta.defaultSegment] : [],
          is_active: true,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();
      if (error) throw error;
      if (data?.id) {
        setManufacturerId(data.id);
        addToast(`Created "${data.manufacturer_name}" and linked to this upload.`, 'success');
        onUploadComplete();
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to auto-create manufacturer.', 'error');
    } finally {
      setAutoCreatingMfg(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheets = wb.SheetNames || [];
      if (sheets.length === 0) {
        addToast('No worksheets found in this file.', 'error');
        return;
      }
      setFileName(file.name);
      setWorkbook(wb);
      setSheetNames(sheets);
      setSelectedSheet(sheets[0]);
      setCommitSummary(null);
      await loadSheetData(wb, sheets[0], manufacturerId);
      setStep(2);
    } catch (err) {
      addToast(
        err instanceof Error ? `Failed to parse file: ${err.message}` : 'Failed to parse spreadsheet.',
        'error',
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSheetChange = async (sheet: string) => {
    setSelectedSheet(sheet);
    if (workbook) {
      await loadSheetData(workbook, sheet, manufacturerId);
    }
  };

  const existingByFingerprint = useMemo(() => {
    const map = new Map<string, ManufacturerApprovalWithVendor>();
    for (const a of existingApprovals) {
      if (a.manufacturer_id === manufacturerId) {
        map.set(a.dedupe_fingerprint, a);
      }
    }
    return map;
  }, [existingApprovals, manufacturerId]);

  const previewRows = useMemo<ParsedPreviewRow[]>(() => {
    if (!manufacturerId || rawRows.length === 0) return [];
    const compCol = columnMap.raw_composition;
    const seenInFile = new Set<string>();

    return rawRows.map((row, idx) => {
      const rawComp = compCol ? String(row[compCol] ?? '').trim() : '';
      const normalized = normalizeComposition(rawComp);

      if (!rawComp || !normalized) {
        return {
          rowNum: idx + 2,
          classification: 'invalid',
          reason: 'Missing composition / salt',
          rawComposition: rawComp,
          normalizedComposition: '',
          dosageForm: null,
          segment: null,
          regulatoryCategory: fallbackRegCategory,
          approvalType: fallbackApprovalType,
          hsnCode: '3004',
          packing: null,
          quotedRate: null,
          rateUnit: 'Per Strip / Unit',
          moq: null,
          gstPercent: 5,
          notes: null,
          dedupeFingerprint: '',
        };
      }

      const str = (key: PurchaseMappingFieldKey) => {
        const col = columnMap[key];
        return col ? String(row[col] ?? '').trim() : '';
      };

      const dosageForm = str('dosage_form') || null;
      const segment = str('segment') || fallbackSegment || null;
      const regulatoryCategory = str('regulatory_category') || fallbackRegCategory || 'Drug / Pharma';
      const approvalType = str('approval_type') || fallbackApprovalType || 'State FDA';
      const hsnCode = str('hsn_code') || '3004';
      const packing = str('packing') || null;
      const quotedRate = parseNumericValue(str('quoted_rate'));
      const rateUnit = str('rate_unit') || 'Per Strip / Unit';
      const moqRaw = parseNumericValue(str('moq'));
      const moq = moqRaw !== null ? Math.round(moqRaw) : null;
      const gstRaw = parseNumericValue(str('gst_percent'));
      const gstPercent = gstRaw !== null ? gstRaw : 5;
      const notes = str('notes') || null;

      const fingerprint = buildDedupeFingerprint(manufacturerId, normalized, dosageForm, packing, notes);

      if (seenInFile.has(fingerprint)) {
        return {
          rowNum: idx + 2,
          classification: 'duplicate',
          reason: 'Duplicate row inside uploaded file',
          rawComposition: rawComp,
          normalizedComposition: normalized,
          dosageForm,
          segment,
          regulatoryCategory,
          approvalType,
          hsnCode,
          packing,
          quotedRate,
          rateUnit,
          moq,
          gstPercent,
          notes,
          dedupeFingerprint: fingerprint,
        };
      }
      seenInFile.add(fingerprint);

      const existing = existingByFingerprint.get(fingerprint);
      if (existing) {
        const rateChanged =
          quotedRate !== null &&
          Number(existing.quoted_rate ?? -1) !== Number(quotedRate);
        const moqChanged =
          moq !== null &&
          Number(existing.moq ?? -1) !== Number(moq);
        const segChanged = Boolean(segment && existing.segment !== segment);
        const notesChanged = Boolean(notes && existing.notes !== notes);
        const approvalChanged = Boolean(approvalType && existing.approval_type !== approvalType);

        if (rateChanged || moqChanged || segChanged || notesChanged || approvalChanged) {
          return {
            rowNum: idx + 2,
            classification: 'update',
            reason: rateChanged ? 'Quoted rate updated' : 'Details updated',
            rawComposition: rawComp,
            normalizedComposition: normalized,
            dosageForm,
            segment,
            regulatoryCategory,
            approvalType,
            hsnCode,
            packing,
            quotedRate,
            rateUnit,
            moq,
            gstPercent,
            notes,
            dedupeFingerprint: fingerprint,
          };
        }

        return {
          rowNum: idx + 2,
          classification: 'duplicate',
          reason: 'Already exists unchanged',
          rawComposition: rawComp,
          normalizedComposition: normalized,
          dosageForm,
          segment,
          regulatoryCategory,
          approvalType,
          hsnCode,
          packing,
          quotedRate,
          rateUnit,
          moq,
          gstPercent,
          notes,
          dedupeFingerprint: fingerprint,
        };
      }

      return {
        rowNum: idx + 2,
        classification: 'new',
        rawComposition: rawComp,
        normalizedComposition: normalized,
        dosageForm,
        segment,
        regulatoryCategory,
        approvalType,
        hsnCode,
        packing,
        quotedRate,
        rateUnit,
        moq,
        gstPercent,
        notes,
        dedupeFingerprint: fingerprint,
      };
    });
  }, [
    manufacturerId,
    rawRows,
    columnMap,
    fallbackSegment,
    fallbackApprovalType,
    fallbackRegCategory,
    existingByFingerprint,
  ]);

  const counts = useMemo(() => {
    let newCount = 0;
    let updatedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    for (const r of previewRows) {
      if (r.classification === 'new') newCount += 1;
      else if (r.classification === 'update') updatedCount += 1;
      else if (r.classification === 'duplicate') duplicateCount += 1;
      else invalidCount += 1;
    }
    return { newCount, updatedCount, duplicateCount, invalidCount };
  }, [previewRows]);

  const downloadInvalidRows = () => {
    const bad = previewRows.filter((r) => r.classification === 'invalid');
    if (bad.length === 0) return;
    const csv = [
      'Row,Reason,RawComposition',
      ...bad.map((r) => `${r.rowNum},"${(r.reason || '').replace(/"/g, '""')}","${r.rawComposition.replace(/"/g, '""')}"`),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invalid_approvals_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCommit = async () => {
    if (!manufacturerId) {
      addToast('Select a manufacturer first.', 'error');
      return;
    }
    const toUpsert = previewRows.filter(
      (r) => r.classification === 'new' || r.classification === 'update',
    );
    if (toUpsert.length === 0) {
      addToast('No new or updated rows to commit.', 'info');
      return;
    }

    setIsCommitting(true);
    setProgressPct(5);
    const nowIso = new Date().toISOString();

    try {
      const payloads = toUpsert.map((r) => ({
        manufacturer_id: manufacturerId,
        raw_composition: r.rawComposition,
        normalized_composition: r.normalizedComposition,
        dosage_form: r.dosageForm,
        segment: r.segment,
        regulatory_category: r.regulatoryCategory,
        approval_type: r.approvalType,
        hsn_code: r.hsnCode || '3004',
        packing: r.packing,
        quoted_rate: r.quotedRate,
        rate_unit: r.rateUnit,
        moq: r.moq,
        gst_percent: r.gstPercent,
        rate_updated_at: r.quotedRate !== null ? nowIso : null,
        source_file_name: fileName || null,
        dedupe_fingerprint: r.dedupeFingerprint,
        notes: r.notes,
        is_active: true,
        created_by: user?.id ?? null,
        updated_at: nowIso,
      }));

      for (let i = 0; i < payloads.length; i += BATCH_SIZE) {
        const chunk = payloads.slice(i, i + BATCH_SIZE);
        const { error } = await supabase
          .from('manufacturer_approvals')
          .upsert(chunk, { onConflict: 'manufacturer_id,dedupe_fingerprint' });
        if (error) throw error;
        const pct = Math.min(95, Math.round(((i + chunk.length) / payloads.length) * 95));
        setProgressPct(pct);
      }

      if (rememberMapping) {
        const mfgName = manufacturers.find((m) => m.id === manufacturerId)?.manufacturer_name || 'Vendor';
        await supabase.from('purchase_upload_mappings').insert({
          manufacturer_id: manufacturerId,
          mapping_name: `${mfgName} — ${fileName || 'Default'}`,
          column_map: columnMap,
          updated_by: user?.id ?? null,
          updated_at: nowIso,
        });
      }

      setProgressPct(100);
      setCommitSummary({
        newCount: counts.newCount,
        updatedCount: counts.updatedCount,
        skippedDuplicates: counts.duplicateCount,
        skippedInvalid: counts.invalidCount,
      });
      setStep(4);
      addToast(`Uploaded ${toUpsert.length.toLocaleString('en-IN')} approvals successfully!`, 'success');
      onUploadComplete();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Batch upload failed.', 'error');
    } finally {
      setIsCommitting(false);
    }
  };

  const resetWizard = () => {
    setStep(1);
    setFileName('');
    setWorkbook(null);
    setSheetNames([]);
    setSelectedSheet('');
    setHeaders([]);
    setRawRows([]);
    setColumnMap({});
    setCommitSummary(null);
    setProgressPct(0);
  };

  return (
    <div className="space-y-4">
      {/* Stepper Header */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-sm text-xs">
        {[
          { n: 1, label: '1. Manufacturer & File' },
          { n: 2, label: '2. Column Auto-Mapping' },
          { n: 3, label: '3. Dry-Run Preview' },
          { n: 4, label: '4. Committed' },
        ].map((s, i) => (
          <React.Fragment key={s.n}>
            <span
              className={`rounded-lg px-3 py-1.5 font-bold ${
                step === s.n
                  ? 'bg-primary text-primary-foreground'
                  : step > s.n
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              {s.label}
            </span>
            {i < 3 && <ArrowRight className="size-3.5 text-muted-foreground hidden sm:inline" />}
          </React.Fragment>
        ))}
        {step > 1 && (
          <button
            type="button"
            onClick={resetWizard}
            className="ml-auto inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-semibold hover:bg-muted cursor-pointer"
          >
            <RefreshCw className="size-3" /> Start Over
          </button>
        )}
      </div>

      {/* Step 1: Select Manufacturer & Upload File */}
      {step === 1 && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-50/40 dark:bg-emerald-950/20 p-4">
            <div>
              <h3 className="text-xs font-bold text-foreground">
                Smart Top-Header Excel Template (.xlsx)
              </h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Enter the manufacturer&apos;s Company Name, City/State, GSTIN &amp; License ONCE at the top of Sheet 1 — no need to repeat it on every salt row.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadApprovalTemplateXlsx(
                  manufacturers.find((m) => m.id === manufacturerId) || null,
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
            >
              <Download className="size-3.5" />
              Download Approval Template (.xlsx)
            </button>
          </div>

          <div className="max-w-xl space-y-2">
            <label className="text-xs font-bold text-foreground">
              Select Third-Party Manufacturer <span className="font-normal text-muted-foreground">(optional if using Top-Header Template)</span>
            </label>
            <div className="flex items-center gap-2">
              <select
                value={manufacturerId}
                onChange={(e) => setManufacturerId(e.target.value)}
                className="flex-1 rounded-xl border border-input bg-background px-3 py-2.5 text-sm text-foreground"
              >
                <option value="">Auto-detect from template OR choose manufacturer...</option>
                {manufacturers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.manufacturer_name} {m.city ? `(${m.city})` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={onQuickAddManufacturer}
                className="inline-flex items-center gap-1 rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-bold hover:bg-muted cursor-pointer whitespace-nowrap"
              >
                <Plus className="size-3.5" /> Quick Add
              </button>
            </div>
          </div>

          <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary/50 bg-primary/5 hover:bg-primary/10 p-10 text-center transition-colors cursor-pointer">
            <FileSpreadsheet className="size-10 text-primary mb-3" />
            <p className="text-sm font-bold text-foreground">
              Drop or click to upload `.xlsx`, `.xls`, or `.csv`
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Supports both Madrosc Top-Header Templates and standard flat manufacturer sheets (SheetJS).
            </p>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileSelected}
              className="hidden"
            />
          </label>
        </div>
      )}

      {/* Step 2: Smart Column Auto-Mapping */}
      {step === 2 && (
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4">
          {detectedMeta?.detected && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-950/25 p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-emerald-800 dark:text-emerald-300">
                  Detected Manufacturer from Sheet Header: {detectedMeta.manufacturerName || '(Blank in B2)'}
                </p>
                <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80 mt-0.5">
                  {[
                    detectedMeta.plantCityState && `Location: ${detectedMeta.plantCityState}`,
                    detectedMeta.gstin && `GSTIN: ${detectedMeta.gstin}`,
                    detectedMeta.mfgLicenseNo && `Lic: ${detectedMeta.mfgLicenseNo}`,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Top-header metadata block parsed automatically (example rows ignored).'}
                </p>
              </div>
              {detectedMeta.manufacturerName && !manufacturerId && (
                <button
                  type="button"
                  disabled={autoCreatingMfg}
                  onClick={() => void handleAutoCreateManufacturer()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  {autoCreatingMfg
                    ? 'Creating...'
                    : `Auto-Create "${detectedMeta.manufacturerName}" & Continue Upload`}
                </button>
              )}
            </div>
          )}

          {!manufacturerId && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-50/40 dark:bg-amber-950/20 p-3 text-xs">
              <span className="font-bold text-amber-800 dark:text-amber-300">Select Manufacturer to continue:</span>
              <select
                value={manufacturerId}
                onChange={(e) => setManufacturerId(e.target.value)}
                className="flex-1 min-w-[200px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
              >
                <option value="">Choose manufacturer...</option>
                {manufacturers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.manufacturer_name} {m.city ? `(${m.city})` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={openQuickAddPreFilled}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 cursor-pointer whitespace-nowrap"
              >
                <Plus className="size-3.5" />
                + Quick Add Manufacturer
              </button>
            </div>
          )}

          {quickAddOpen && (
            <form
              onSubmit={handleQuickAddSave}
              className="rounded-xl border border-primary/40 bg-primary/5 p-4 text-xs space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-foreground">Quick Add Manufacturer (keeps uploaded sheet &amp; mappings)</h4>
                <button
                  type="button"
                  onClick={() => setQuickAddOpen(false)}
                  className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="font-semibold text-muted-foreground">Company / Plant Name *</label>
                  <input
                    type="text"
                    required
                    value={qaName}
                    onChange={(e) => setQaName(e.target.value)}
                    placeholder="e.g. Polestar Power Industries (Pharma Division)"
                    className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground">Default Segment</label>
                  <select
                    value={qaSegment}
                    onChange={(e) => setQaSegment(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                  >
                    {MANUFACTURING_SEGMENTS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground">City</label>
                  <input
                    type="text"
                    value={qaCity}
                    onChange={(e) => setQaCity(e.target.value)}
                    placeholder="e.g. Baddi"
                    className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground">State</label>
                  <input
                    type="text"
                    value={qaState}
                    onChange={(e) => setQaState(e.target.value)}
                    placeholder="e.g. Himachal Pradesh"
                    className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground">GSTIN (Optional)</label>
                  <input
                    type="text"
                    value={qaGstin}
                    onChange={(e) => setQaGstin(e.target.value.toUpperCase())}
                    placeholder="02XXXXX..."
                    className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-foreground"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={autoCreatingMfg}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  {autoCreatingMfg ? 'Creating...' : 'Save & Link Manufacturer'}
                </button>
              </div>
            </form>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Map Columns — {fileName} ({rawRows.length.toLocaleString('en-IN')} rows)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Fuzzy auto-mapping applied. Saved vendor layouts are loaded automatically.
              </p>
            </div>
            {sheetNames.length > 1 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-muted-foreground">Worksheet Tab:</span>
                <select
                  value={selectedSheet}
                  onChange={(e) => handleSheetChange(e.target.value)}
                  className="rounded-lg border border-input bg-background px-2.5 py-1.5 font-semibold"
                >
                  {sheetNames.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {PURCHASE_MAPPING_FIELDS.map((field) => (
              <div key={field.key}>
                <label className="font-semibold text-muted-foreground">
                  {field.label} {field.required && <span className="text-rose-500">*</span>}
                </label>
                <select
                  value={columnMap[field.key] || ''}
                  onChange={(e) =>
                    setColumnMap((prev) => ({
                      ...prev,
                      [field.key]: e.target.value || undefined,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-foreground"
                >
                  <option value="">— Ignore / Use Default —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Fallbacks if Excel omits Segment / Approval Type / Reg Category */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-border bg-muted/25 p-3.5 text-xs">
            <div>
              <label className="font-semibold text-muted-foreground">Default Segment (if blank)</label>
              <select
                value={fallbackSegment}
                onChange={(e) => setFallbackSegment(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5"
              >
                {MANUFACTURING_SEGMENTS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Default Approval Type</label>
              <select
                value={fallbackApprovalType}
                onChange={(e) => setFallbackApprovalType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5"
              >
                {APPROVAL_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Default Regulatory Category</label>
              <select
                value={fallbackRegCategory}
                onChange={(e) => setFallbackRegCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5"
              >
                {REGULATORY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMapping}
                onChange={(e) => setRememberMapping(e.target.checked)}
                className="rounded border-input text-primary"
              />
              Remember this column layout for this manufacturer
            </label>
            <button
              type="button"
              disabled={!columnMap.raw_composition || !manufacturerId}
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer disabled:opacity-50"
            >
              Run Dry-Run Preview <ArrowRight className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Dry-Run Preview & Validation */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-4 shadow-sm text-xs">
            <span className="rounded-full bg-emerald-100 px-3 py-1 font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              {counts.newCount.toLocaleString('en-IN')} New Approvals
            </span>
            <span className="rounded-full bg-blue-100 px-3 py-1 font-bold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
              {counts.updatedCount.toLocaleString('en-IN')} Existing — Updated
            </span>
            <span className="rounded-full bg-muted px-3 py-1 font-bold text-muted-foreground">
              {counts.duplicateCount.toLocaleString('en-IN')} Exact Duplicates (Skipped)
            </span>
            <span className="rounded-full bg-rose-100 px-3 py-1 font-bold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
              {counts.invalidCount.toLocaleString('en-IN')} Invalid (Skipped)
            </span>
            {counts.invalidCount > 0 && (
              <button
                type="button"
                onClick={downloadInvalidRows}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 dark:text-rose-300 cursor-pointer"
              >
                <Download className="size-3" /> Error CSV
              </button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-lg border border-border px-3 py-1.5 font-semibold hover:bg-muted cursor-pointer"
              >
                Back to Mapping
              </button>
              <button
                type="button"
                disabled={isCommitting || counts.newCount + counts.updatedCount === 0}
                onClick={handleCommit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
              >
                <Upload className="size-3.5" />
                {isCommitting
                  ? `Uploading... ${progressPct}%`
                  : `Commit ${(counts.newCount + counts.updatedCount).toLocaleString('en-IN')} Rows`}
              </button>
            </div>
          </div>

          {isCommitting && (
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-emerald-600 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-border bg-muted text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Row</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Raw Composition</th>
                    <th className="px-3 py-2.5">Form / Segment</th>
                    <th className="px-3 py-2.5">Packing</th>
                    <th className="px-3 py-2.5 text-right">Rate</th>
                    <th className="px-3 py-2.5 text-right">MOQ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {previewRows.slice(0, 150).map((r) => (
                    <tr key={r.rowNum} className="hover:bg-muted/20">
                      <td className="px-3 py-2 font-mono text-muted-foreground">{r.rowNum}</td>
                      <td className="px-3 py-2">
                        {r.classification === 'new' && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">New</span>
                        )}
                        {r.classification === 'update' && (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">Update</span>
                        )}
                        {r.classification === 'duplicate' && (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">Duplicate</span>
                        )}
                        {r.classification === 'invalid' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                            <AlertCircle className="size-2.5" /> {r.reason || 'Invalid'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 max-w-[260px] truncate font-medium text-foreground">
                        {r.rawComposition || '—'}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {[r.dosageForm, r.segment].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{r.packing || '—'}</td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {r.quotedRate !== null ? `₹${r.quotedRate.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {r.moq !== null ? r.moq.toLocaleString('en-IN') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {previewRows.length > 150 && (
              <div className="border-t border-border bg-muted/25 px-3 py-2 text-[11px] text-muted-foreground">
                Previewing first 150 of {previewRows.length.toLocaleString('en-IN')} rows. All valid rows will be committed in safe 200-row batches.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 4: Completion Summary */}
      {step === 4 && commitSummary && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-8 text-center space-y-4">
          <CheckCircle2 className="size-12 text-emerald-600 mx-auto" />
          <div>
            <h3 className="text-lg font-bold text-foreground">Approval Upload Complete</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {commitSummary.newCount.toLocaleString('en-IN')} new ·{' '}
              {commitSummary.updatedCount.toLocaleString('en-IN')} updated ·{' '}
              {commitSummary.skippedDuplicates.toLocaleString('en-IN')} duplicates skipped ·{' '}
              {commitSummary.skippedInvalid.toLocaleString('en-IN')} invalid skipped
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onJumpToSearch(manufacturerId)}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer"
            >
              Search Uploaded Approvals
            </button>
            <button
              type="button"
              onClick={resetWizard}
              className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
            >
              Upload Another File
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
