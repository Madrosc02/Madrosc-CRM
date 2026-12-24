import * as XLSX from 'xlsx';
import type { Manufacturer, PurchaseOrder, PurchasePaymentStatus } from '../types/purchase';
import { getGstStateCode, INDIAN_STATE_GST_CODES } from '../utils/purchaseNormalization';
import { normalizeComposition } from '../utils/purchaseNormalization';
import type { LiveProductRecord } from './purchaseInvoiceSync';

export interface ParsedDirectoryManufacturer {
  name: string;
  contactPerson: string;
  phone: string;
  alternatePhone: string;
  city: string;
  state: string;
  stateCode: string;
  segments: string[];
  notes: string;
  matchedExistingId: string | null;
  matchedExistingName: string | null;
}

export interface ParsedRegisterPoRow {
  rowKey: string;
  poNumber: string;
  poDate: string;
  brandName: string;
  composition: string;
  compositionSource: 'excel' | 'catalog' | 'default';
  manufacturerRaw: string;
  resolvedManufacturerName: string;
  matchedManufacturerId: string | null;
  fuzzyCandidateId: string | null;
  fuzzyCandidateName: string | null;
  orderType: 'New Order' | 'Repeat Order';
  productionStage: string;
  mailConfirmed: boolean;
  dosageForm: string;
  packing: string;
  qty: number;
  unitRate: number;
  mrp: number | null;
  gstPercent: number;
  baseValue: number;
  grandTotal: number;
  paymentStatus: PurchasePaymentStatus;
  advancePaid: number;
  cylinderNote: string;
  remarks: string;
  targetDate: string | null;
  isExistingPo: boolean;
  existingPoId: string | null;
  warnings: string[];
}

export interface ParsedPoMasterWorkbook {
  poSheetName: string | null;
  mfgSheetName: string | null;
  poRows: ParsedRegisterPoRow[];
  manufacturers: ParsedDirectoryManufacturer[];
}

function normName(s: unknown): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function formatLocalYmd(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function excelSerialOrDateToIso(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    // SheetJS `cellDates: true` can produce local midnight (or 23:59:xx from Excel epoch rounding).
    // Guard against 23:58-23:59 rounding artifact and ALWAYS format using local calendar Y-M-D
    // so IST dates like 2026-12-21 never shift to 2026-12-20 via UTC `.toISOString()`.
    const rounded = new Date(val.getTime());
    if (rounded.getHours() === 23 && rounded.getMinutes() >= 58) {
      rounded.setMinutes(rounded.getMinutes() + 5);
    }
    return formatLocalYmd(rounded);
  }
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    // Convert Excel serial number using UTC calendar fields so timezone never shifts the day
    const dt = new Date(Math.round((val - 25569) * 86400 * 1000));
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(s);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return formatLocalYmd(parsed);
  return null;
}

function parseNumericSafe(val: unknown): { num: number | null; rawText: string } {
  if (val === null || val === undefined || val === '') return { num: null, rawText: '' };
  if (typeof val === 'number' && Number.isFinite(val)) return { num: val, rawText: String(val) };
  const rawText = String(val).trim();
  const cleaned = rawText.replace(/[₹,\s]/g, '');
  if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { num: Number(cleaned), rawText };
  }
  return { num: null, rawText };
}

function mapExcelStage(raw: unknown): { stage: string; wasBlank: boolean } {
  const s = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!s) return { stage: 'PO Issued', wasBlank: true };
  if (s.includes('cancel')) return { stage: 'Cancelled', wasBlank: false };
  if (
    s.includes('received') ||
    s.includes('delivered') ||
    s.includes('grn') ||
    /^5\b/.test(s)
  ) {
    return { stage: 'GRN Received in Marg', wasBlank: false };
  }
  if (s.includes('dispatch') || s.includes('bilty') || /^4\b/.test(s)) {
    return { stage: 'Dispatched / Bilty', wasBlank: false };
  }
  if (s.includes('qc') || s.includes('coa')) return { stage: 'QC / COA Ready', wasBlank: false };
  if (s.includes('production') || /^3\b/.test(s)) {
    return { stage: 'Under Production', wasBlank: false };
  }
  if (s.includes('artwork approved')) return { stage: 'Artwork Approved', wasBlank: false };
  if (s.includes('artwork') || s.includes('cylinder') || /^2\b/.test(s)) {
    return { stage: 'Artwork & Cylinder Pending', wasBlank: false };
  }
  if (s.includes('confirm')) return { stage: 'Confirmed on Mail', wasBlank: false };
  if (s.includes('placed') || /^1\b/.test(s)) return { stage: 'PO Issued', wasBlank: false };
  return { stage: 'PO Issued', wasBlank: false };
}

function mapExcelPaymentStatus(raw: unknown): { status: PurchasePaymentStatus; extraTerm?: string } {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('unpaid') || s.includes('pending')) return { status: 'Unpaid' };
  if (s.includes('partial')) return { status: 'Partially Paid' };
  if (s.includes('advance')) return { status: 'Advance Paid' };
  if (s.includes('credit')) return { status: 'Unpaid', extraTerm: 'Credit Terms' };
  if (s.includes('paid')) return { status: 'Fully Paid' };
  return { status: 'Unpaid' };
}

function mapDivisionToSegments(rawDivision: string): string[] {
  const s = rawDivision.toLowerCase();
  const segs: string[] = [];
  if (s.includes('beta') || s.includes('antibiotic')) segs.push('Beta-Lactam (Beta)');
  if (s.includes('inject') || s.includes('dry powder')) segs.push('Injectables (Inj)');
  if (s.includes('softgel')) segs.push('Softgel');
  if (s.includes('nutra') || s.includes('fssai')) segs.push('Nutraceutical / FSSAI');
  if (s.includes('liquid') || s.includes('syrup')) segs.push('Syrups / Liquids');
  if (s.includes('derma') || s.includes('oint') || s.includes('gel') || s.includes('cream')) {
    segs.push('Derma', 'Ointments / External');
  }
  if (s.includes('ayur') || s.includes('herbal')) segs.push('Ayurvedic');
  if (s.includes('tab') || s.includes('cap') || s.includes('general')) {
    segs.push('General (Tabs/Caps)');
  }
  if (segs.length === 0 && rawDivision.trim()) {
    segs.push('General (Tabs/Caps)');
  }
  return Array.from(new Set(segs));
}

function parseLocationToCityState(rawLoc: string): { city: string; state: string; stateCode: string } {
  const clean = rawLoc.trim();
  if (!clean) return { city: '', state: '', stateCode: '' };
  const parts = clean.split(/[,\/\-]/).map((p) => p.trim()).filter(Boolean);
  let matchedState = '';
  for (const part of parts) {
    const found = INDIAN_STATE_GST_CODES.find(
      (st) => st.name.toLowerCase() === part.toLowerCase() || part.toLowerCase().includes(st.name.toLowerCase()),
    );
    if (found) {
      matchedState = found.name;
      break;
    }
  }
  if (!matchedState) {
    const lower = clean.toLowerCase();
    if (lower.includes('baddi') || lower.includes('solan') || lower.includes('himachal') || lower.includes('hp')) {
      matchedState = 'Himachal Pradesh';
    } else if (lower.includes('chandigarh') || lower.includes('chd')) {
      matchedState = 'Chandigarh';
    } else if (lower.includes('punjab') || lower.includes('mohali') || lower.includes('zirakpur') || lower.includes('derabassi')) {
      matchedState = 'Punjab';
    } else if (lower.includes('panchkula') || lower.includes('ambala') || lower.includes('haryana') || lower.includes('karnal')) {
      matchedState = 'Haryana';
    } else if (lower.includes('roorkee') || lower.includes('haridwar') || lower.includes('dehradun') || lower.includes('uttarakhand')) {
      matchedState = 'Uttarakhand';
    } else if (lower.includes('ahmedabad') || lower.includes('gujarat') || lower.includes('vadodara')) {
      matchedState = 'Gujarat';
    }
  }
  const city = parts[0] && parts[0].toLowerCase() !== matchedState.toLowerCase() ? parts[0] : '';
  return {
    city,
    state: matchedState,
    stateCode: getGstStateCode(matchedState),
  };
}

function diceSimilarity(a: string, b: string): number {
  const s1 = normName(a);
  const s2 = normName(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 3 || s2.length < 3) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = bigrams.get(bg) || 0;
    if (count > 0) {
      bigrams.set(bg, count - 1);
      hits += 1;
    }
  }
  return (2 * hits) / (s1.length - 1 + s2.length - 1);
}

function findHeaderRow(grid: unknown[][], markers: string[], maxScanRows = 25): number {
  const lowerMarkers = markers.map((m) => m.toLowerCase());
  for (let r = 0; r < Math.min(grid.length, maxScanRows); r++) {
    const row = grid[r];
    if (!Array.isArray(row)) continue;
    const joined = row.map((c) => String(c ?? '').toLowerCase()).join(' | ');
    const matchCount = lowerMarkers.filter((m) => joined.includes(m)).length;
    if (matchCount >= Math.min(2, lowerMarkers.length)) return r;
  }
  return -1;
}

function getColIdx(headers: string[], candidates: string[]): number {
  for (const cand of candidates) {
    const exact = headers.findIndex((h) => h === cand.toLowerCase());
    if (exact >= 0) return exact;
  }
  for (const cand of candidates) {
    const partial = headers.findIndex((h) => h.includes(cand.toLowerCase()));
    if (partial >= 0) return partial;
  }
  return -1;
}

export async function parsePoMasterExcelWorkbook(
  file: File,
  existingManufacturers: Manufacturer[],
  existingOrders: PurchaseOrder[],
  existingProducts: LiveProductRecord[],
): Promise<ParsedPoMasterWorkbook> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });

  // Detect PO sheet
  let poSheetName: string | null =
    wb.SheetNames.find((n) => n.toLowerCase().includes('2_po_master')) ||
    wb.SheetNames.find((n) => n.toLowerCase().includes('po_master')) ||
    wb.SheetNames.find((n) => n.toLowerCase().includes('po register')) ||
    null;

  if (!poSheetName) {
    for (const sName of wb.SheetNames) {
      const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sName], { header: 1, defval: '' });
      if (findHeaderRow(grid, ['po ref', 'brand', 'manufacturer'], 12) >= 0) {
        poSheetName = sName;
        break;
      }
    }
  }

  // Detect Manufacturer Directory sheet
  let mfgSheetName: string | null =
    wb.SheetNames.find((n) => n.toLowerCase().includes('5_manufacturer')) ||
    wb.SheetNames.find((n) => n.toLowerCase().includes('manufacturer_directory')) ||
    null;

  if (!mfgSheetName) {
    for (const sName of wb.SheetNames) {
      const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sName], { header: 1, defval: '' });
      if (findHeaderRow(grid, ['standardized manufacturer', 'manufacturer name'], 25) >= 0 && sName !== poSheetName) {
        mfgSheetName = sName;
        break;
      }
    }
  }

  // Build exact lookup maps
  const mfgByNorm = new Map<string, Manufacturer>();
  for (const m of existingManufacturers) {
    mfgByNorm.set(normName(m.manufacturer_name), m);
  }

  const orderByPoNo = new Map<string, PurchaseOrder>();
  for (const o of existingOrders) {
    if (!o.deleted_at) {
      orderByPoNo.set(o.po_number.trim().toLowerCase(), o);
    }
  }

  const prodByBrandNorm = new Map<string, LiveProductRecord>();
  for (const p of existingProducts) {
    prodByBrandNorm.set(normName(p.brand_name), p);
  }

  // 1. Parse 5_Manufacturer_Directory if present
  const parsedMfgs: ParsedDirectoryManufacturer[] = [];
  if (mfgSheetName) {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[mfgSheetName], {
      header: 1,
      defval: '',
    });
    const hdrIdx = findHeaderRow(grid, ['standardized manufacturer', 'manufacturer name'], 25);
    if (hdrIdx >= 0) {
      const headers = (grid[hdrIdx] || []).map((c) => String(c ?? '').trim().toLowerCase());
      const cName = getColIdx(headers, ['standardized manufacturer name', 'manufacturer name', 'plant name']);
      const cContact = getColIdx(headers, ['contact person', 'contact']);
      const cPhone = getColIdx(headers, ['phone', 'mobile']);
      const cAltPhone = getColIdx(headers, ['alternate phone', 'alt phone', 'secondary']);
      const cLoc = getColIdx(headers, ['location / state', 'location', 'state', 'city']);
      const cDiv = getColIdx(headers, ['plant / dosage division', 'dosage division', 'division', 'segment']);
      const cNotes = getColIdx(headers, ['notes', 'remarks']);

      for (let r = hdrIdx + 1; r < grid.length; r++) {
        const row = grid[r] || [];
        const rawName = cName >= 0 ? String(row[cName] ?? '').trim() : '';
        if (!rawName || /^total\b/i.test(rawName)) continue;

        const existing = mfgByNorm.get(normName(rawName)) || null;
        const loc = parseLocationToCityState(cLoc >= 0 ? String(row[cLoc] ?? '') : '');
        const segs = mapDivisionToSegments(cDiv >= 0 ? String(row[cDiv] ?? '') : '');

        parsedMfgs.push({
          name: rawName,
          contactPerson: cContact >= 0 ? String(row[cContact] ?? '').trim() : '',
          phone: cPhone >= 0 ? String(row[cPhone] ?? '').trim() : '',
          alternatePhone: cAltPhone >= 0 ? String(row[cAltPhone] ?? '').trim() : '',
          city: loc.city,
          state: loc.state,
          stateCode: loc.stateCode,
          segments: segs,
          notes: cNotes >= 0 ? String(row[cNotes] ?? '').trim() : '',
          matchedExistingId: existing?.id || null,
          matchedExistingName: existing?.manufacturer_name || null,
        });
      }
    }
  }

  // Also include directory names for fuzzy matching checks
  const matchPool = [
    ...existingManufacturers.map((m) => ({ id: m.id, name: m.manufacturer_name })),
  ];

  // 2. Parse 2_PO_Master_Register
  const parsedPoRows: ParsedRegisterPoRow[] = [];
  if (poSheetName) {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[poSheetName], {
      header: 1,
      defval: '',
    });
    const hdrIdx = findHeaderRow(grid, ['po ref', 'brand', 'manufacturer'], 12);
    if (hdrIdx >= 0) {
      const headers = (grid[hdrIdx] || []).map((c) =>
        String(c ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase(),
      );
      const cPoNo = getColIdx(headers, ['po ref #', 'po ref', 'po no', 'po number']);
      const cDate = getColIdx(headers, ['order placed date', 'po date', 'order date', 'date']);
      const cBrand = getColIdx(headers, ['brand / product name', 'brand name', 'brand', 'product name']);
      const cComp = getColIdx(headers, ['composition / salt', 'composition', 'salt']);
      const cMfg = getColIdx(headers, ['manufacturer name', 'manufacturer', 'plant']);
      const cType = getColIdx(headers, ['order type', 'type']);
      // IMPORTANT: Match Dispatch / Delivery Status BEFORE generic 'status' so we NEVER pick 'Payment Status'!
      const cStage = (() => {
        const specific = getColIdx(headers, [
          'dispatch / delivery status',
          'dispatch/delivery status',
          'delivery status',
          'dispatch status',
          'production stage',
          'order status',
          'po status',
          'stage',
        ]);
        if (specific >= 0) return specific;
        return headers.findIndex((h) => h.includes('status') && !h.includes('payment'));
      })();
      const cMail = getColIdx(headers, ['confirmed on mail', 'mail confirmed']);
      const cDosage = getColIdx(headers, ['dosage form', 'form']);
      const cPack = getColIdx(headers, ['packing', 'pack']);
      const cQty = getColIdx(headers, ['qty', 'quantity', 'batch qty']);
      const cRate = getColIdx(headers, ['rate', 'purchase rate', 'unit rate']);
      const cMrp = getColIdx(headers, ['mrp']);
      const cGst = getColIdx(headers, ['gst %', 'gst%', 'gst']);
      const cBase = getColIdx(headers, ['base value', 'taxable']);
      const cTotal = getColIdx(headers, ['total value incl', 'grand total', 'total value', 'total']);
      const cPayStatus = getColIdx(headers, ['payment status', 'payment']);
      const cAdvance = getColIdx(headers, ['advance paid', 'advance']);
      const cCyl = getColIdx(headers, ['cylinder', 'inventory charges']);
      const cRemarks = getColIdx(headers, ['remarks & payment', 'remarks', 'notes']);
      const cTarget = getColIdx(headers, ['special packing / target date', 'target date', 'expected delivery']);

      for (let r = hdrIdx + 1; r < grid.length; r++) {
        const row = grid[r] || [];
        const rawPoNo = cPoNo >= 0 ? String(row[cPoNo] ?? '').trim() : '';
        const rawBrand = cBrand >= 0 ? String(row[cBrand] ?? '').trim() : '';
        const rawMfg = cMfg >= 0 ? String(row[cMfg] ?? '').trim() : '';

        // Strict summary / blank row filter
        if (!rawBrand && !rawMfg) continue;
        if (/^total\b/i.test(rawPoNo) || /^total\b/i.test(rawBrand)) continue;

        const warnings: string[] = [];
        const poNumber = rawPoNo || `LEGACY-${r}`;
        const poDate =
          (cDate >= 0 ? excelSerialOrDateToIso(row[cDate]) : null) || formatLocalYmd(new Date());

        // Stage
        const stageInfo = mapExcelStage(cStage >= 0 ? row[cStage] : '');
        if (stageInfo.wasBlank) {
          warnings.push('Blank status defaulted to PO Issued');
        }

        // GST normalization (0.05 -> 5)
        let gstPercent = 5;
        if (cGst >= 0) {
          const parsedGst = parseNumericSafe(row[cGst]).num;
          if (parsedGst !== null) {
            gstPercent = parsedGst > 0 && parsedGst < 1 ? Math.round(parsedGst * 100) : parsedGst;
          }
        }

        const qty = cQty >= 0 ? Math.max(0, parseNumericSafe(row[cQty]).num ?? 0) : 0;
        const unitRate = cRate >= 0 ? Math.max(0, parseNumericSafe(row[cRate]).num ?? 0) : 0;
        if (unitRate === 0) warnings.push('Rate is ₹0 — review before import');

        const mrpNum = cMrp >= 0 ? parseNumericSafe(row[cMrp]).num : null;
        const baseFromExcel = cBase >= 0 ? parseNumericSafe(row[cBase]).num : null;
        const baseValue =
          baseFromExcel !== null && baseFromExcel > 0
            ? Number(baseFromExcel.toFixed(2))
            : Number((qty * unitRate).toFixed(2));
        const totalFromExcel = cTotal >= 0 ? parseNumericSafe(row[cTotal]).num : null;
        const grandTotal =
          totalFromExcel !== null && totalFromExcel > 0
            ? Math.round(totalFromExcel)
            : Math.round(baseValue * (1 + gstPercent / 100));

        // Payment & Non-Numeric Advance Safety
        const payInfo = mapExcelPaymentStatus(cPayStatus >= 0 ? row[cPayStatus] : '');
        const advParsed = cAdvance >= 0 ? parseNumericSafe(row[cAdvance]) : { num: null, rawText: '' };
        let advancePaid = advParsed.num !== null ? Math.max(0, advParsed.num) : 0;
        let extraAdvanceNote = '';
        if (advParsed.num === null && advParsed.rawText) {
          extraAdvanceNote = `Excel Advance Note: ${advParsed.rawText}`;
          warnings.push(`Text advance "${advParsed.rawText}" saved in remarks`);
        }
        if (payInfo.status === 'Fully Paid' && advancePaid === 0 && grandTotal > 0) {
          advancePaid = grandTotal;
        }

        const rawType = cType >= 0 ? String(row[cType] ?? '').toLowerCase() : '';
        const orderType: 'New Order' | 'Repeat Order' = rawType.includes('new')
          ? 'New Order'
          : 'Repeat Order';

        const rawMail = cMail >= 0 ? String(row[cMail] ?? '').toLowerCase() : '';
        const mailConfirmed =
          rawMail === 'yes' || rawMail === 'y' || rawMail === 'true' || rawMail.includes('confirm');

        // Manufacturer exact & fuzzy check
        const exactMfg = mfgByNorm.get(normName(rawMfg)) || null;
        let fuzzyCandidateId: string | null = null;
        let fuzzyCandidateName: string | null = null;
        if (!exactMfg && rawMfg) {
          let bestScore = 0;
          for (const cand of matchPool) {
            const score = diceSimilarity(rawMfg, cand.name);
            if (score > bestScore) {
              bestScore = score;
              if (score >= 0.52) {
                fuzzyCandidateId = cand.id;
                fuzzyCandidateName = cand.name;
              }
            }
          }
          // Special short-name check like "Polstart" vs "Polestar Power Industries"
          if (!fuzzyCandidateName) {
            const rNorm = normName(rawMfg);
            const prefixMatch = matchPool.find(
              (c) =>
                rNorm.length >= 4 &&
                (normName(c.name).includes(rNorm.slice(0, 4)) &&
                  diceSimilarity(rNorm, c.name.split(/\s+/)[0]) >= 0.6),
            );
            if (prefixMatch) {
              fuzzyCandidateId = prefixMatch.id;
              fuzzyCandidateName = prefixMatch.name;
            }
          }
        }

        // Composition enrichment from live public.products
        const excelComp = cComp >= 0 ? String(row[cComp] ?? '').trim() : '';
        const matchedProd = prodByBrandNorm.get(normName(rawBrand));
        let composition = excelComp;
        let compositionSource: ParsedRegisterPoRow['compositionSource'] = 'excel';
        if (!composition) {
          if (matchedProd?.composition) {
            composition = matchedProd.composition;
            compositionSource = 'catalog';
          } else {
            composition = 'Not Specified (Legacy PO)';
            compositionSource = 'default';
          }
        }

        const rawRemarks = cRemarks >= 0 ? String(row[cRemarks] ?? '').trim() : '';
        const mergedRemarks = [rawRemarks, extraAdvanceNote, payInfo.extraTerm]
          .filter(Boolean)
          .join(' | ');

        const existingPo = orderByPoNo.get(poNumber.toLowerCase()) || null;

        parsedPoRows.push({
          rowKey: `${poNumber}-${r}`,
          poNumber,
          poDate,
          brandName: rawBrand || 'Unspecified Brand',
          composition: normalizeComposition(composition) ? composition : 'Not Specified (Legacy PO)',
          compositionSource,
          manufacturerRaw: rawMfg,
          resolvedManufacturerName: exactMfg?.manufacturer_name || rawMfg,
          matchedManufacturerId: exactMfg?.id || null,
          fuzzyCandidateId,
          fuzzyCandidateName,
          orderType,
          productionStage: stageInfo.stage,
          mailConfirmed,
          dosageForm: cDosage >= 0 ? String(row[cDosage] ?? '').trim() || 'Tablet' : 'Tablet',
          packing: cPack >= 0 ? String(row[cPack] ?? '').trim() || '10*10' : '10*10',
          qty,
          unitRate,
          mrp: mrpNum,
          gstPercent,
          baseValue,
          grandTotal,
          paymentStatus: payInfo.status,
          advancePaid,
          cylinderNote: cCyl >= 0 ? String(row[cCyl] ?? '').trim() : '',
          remarks: mergedRemarks,
          targetDate: cTarget >= 0 ? excelSerialOrDateToIso(row[cTarget]) : null,
          isExistingPo: Boolean(existingPo),
          existingPoId: existingPo?.id || null,
          warnings,
        });
      }
    }
  }

  return {
    poSheetName,
    mfgSheetName,
    poRows: parsedPoRows,
    manufacturers: parsedMfgs,
  };
}
