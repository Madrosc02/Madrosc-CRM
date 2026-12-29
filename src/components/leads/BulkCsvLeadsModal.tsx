import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GitMerge,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { parseCsvRows } from '../../utils';
import {
  LEAD_EXECUTIVES,
  matchMasterStateAndDistrict,
  normalizeGstinCode,
} from '../../lib/leadsEngine';
import {
  buildBulkLeadsExcelTemplateUint8Array,
  resolveSmartLeadSource,
} from '../../lib/leadSourceResolver';
import { cleanIndianLeadPhone } from '../../utils/phoneSanitizer';
import type { Lead, LeadDuplicateMatch, LeadFormData, LeadSource } from '../../types';
import { DuplicateMergeModal } from './DuplicateMergeModal';
import { SmartLeadSourcePicker } from './SmartLeadSourcePicker';
import Spinner from '../ui/Spinner';

interface BulkCsvLeadsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ParsedLeadCsvRow {
  rowNum: number;
  firmName: string;
  firmNameConfirmed: boolean;
  contactPerson: string;
  phone: string;
  alternatePhone: string | null;
  rawPhone: string;
  wasAutoCleaned: boolean;
  phoneCleanNote: string | null;
  email: string;
  state: string;
  district: string;
  rawLocationHint: string;
  stateMatched: boolean;
  districtMatched: boolean;
  source: LeadSource;
  rawSourceInput?: string;
  wasSourceCorrected?: boolean;
  sourceCorrectionNote?: string | null;
  isNewCustomSource?: boolean;
  platformDisplay: string | null;
  campaignName: string;
  gstin: string;
  expectedFirstOrderValue: number;
  assignedTo: string;
  duplicate: LeadDuplicateMatch;
  merged?: boolean;
  invalidReason?: string;
}

const STATE_ABBR_MAP: Record<string, string> = {
  ap: 'Andhra Pradesh',
  mp: 'Madhya Pradesh',
  up: 'Uttar Pradesh',
  hp: 'Himachal Pradesh',
  uk: 'Uttarakhand',
  ua: 'Uttarakhand',
  tn: 'Tamil Nadu',
  ka: 'Karnataka',
  mh: 'Maharashtra',
  gj: 'Gujarat',
  rj: 'Rajasthan',
  pb: 'Punjab',
  hr: 'Haryana',
  jk: 'Jammu and Kashmir',
  'j&k': 'Jammu and Kashmir',
  wb: 'West Bengal',
  br: 'Bihar',
  dl: 'Delhi',
  kl: 'Kerala',
  ts: 'Telangana',
  tg: 'Telangana',
  cg: 'Chhattisgarh',
  jh: 'Jharkhand',
  od: 'Odisha',
  or: 'Odisha',
  as: 'Assam',
  ch: 'Chandigarh',
};

const CITY_TYPO_MAP: Record<string, { state: string; district: string }> = {
  vijawada: { state: 'Andhra Pradesh', district: 'NTR' },
  vijayawada: { state: 'Andhra Pradesh', district: 'NTR' },
  vizag: { state: 'Andhra Pradesh', district: 'Visakhapatnam' },
  hyd: { state: 'Telangana', district: 'Hyderabad' },
  blr: { state: 'Karnataka', district: 'Bengaluru Urban' },
  bangalore: { state: 'Karnataka', district: 'Bengaluru Urban' },
  bengaluru: { state: 'Karnataka', district: 'Bengaluru Urban' },
  bombay: { state: 'Maharashtra', district: 'Mumbai' },
  calcutta: { state: 'West Bengal', district: 'Kolkata' },
  madras: { state: 'Tamil Nadu', district: 'Chennai' },
  gurgaon: { state: 'Haryana', district: 'Gurugram' },
  cochin: { state: 'Kerala', district: 'Ernakulam' },
  allahabad: { state: 'Uttar Pradesh', district: 'Prayagraj' },
  banaras: { state: 'Uttar Pradesh', district: 'Varanasi' },
  benaras: { state: 'Uttar Pradesh', district: 'Varanasi' },
  baroda: { state: 'Gujarat', district: 'Vadodara' },
  poona: { state: 'Maharashtra', district: 'Pune' },
  mysore: { state: 'Karnataka', district: 'Mysuru' },
  trivandrum: { state: 'Kerala', district: 'Thiruvananthapuram' },
  calicut: { state: 'Kerala', district: 'Kozhikode' },
};

// Build unique reverse lookup (district name -> state) only for unambiguous districts
const UNIQUE_DISTRICT_TO_STATE = (() => {
  const candidates = new Map<string, Set<string>>();
  for (const state of indianStates) {
    for (const dist of indianStatesAndDistricts[state] || []) {
      const key = dist.trim().toLowerCase();
      if (!candidates.has(key)) candidates.set(key, new Set());
      candidates.get(key)!.add(state);
    }
  }
  const unique = new Map<string, { state: string; district: string }>();
  for (const state of indianStates) {
    for (const dist of indianStatesAndDistricts[state] || []) {
      const key = dist.trim().toLowerCase();
      if (candidates.get(key)?.size === 1) {
        unique.set(key, { state, district: dist });
      }
    }
  }
  return unique;
})();

function normalizeHeaderKey(raw: string): string {
  return String(raw || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-?()/:.]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function buildRowFieldMap(headers: string[], values: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  headers.forEach((rawHeader, idx) => {
    const val = (values[idx] || '').trim();
    const norm = normalizeHeaderKey(rawHeader);
    if (!norm) return;
    if (!(norm in map) || (!map[norm] && val)) {
      map[norm] = val;
    }
    const compact = norm.replace(/_/g, '');
    if (compact && (!(compact in map) || (!map[compact] && val))) {
      map[compact] = val;
    }
  });
  return map;
}

function pickField(map: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    const v = map[k];
    if (v && v.trim()) return v.trim();
  }
  for (const k of keys) {
    const compact = k.replace(/_/g, '');
    const v = map[compact];
    if (v && v.trim()) return v.trim();
  }
  return '';
}

function hasAnyHeader(headers: string[], keys: string[]): boolean {
  const set = new Set<string>();
  headers.forEach((h) => {
    const norm = normalizeHeaderKey(h);
    if (!norm) return;
    set.add(norm);
    set.add(norm.replace(/_/g, ''));
  });
  return keys.some((k) => set.has(k) || set.has(k.replace(/_/g, '')));
}

function parseDelimitedText(text: string, delimiter: '\t' | ','): string[][] {
  if (delimiter === ',') return parseCsvRows(text);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === '\t') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    rows.push(currentRow);
  }
  return rows.filter((row) => row.some((cell) => cell.length > 0));
}

async function readSpreadsheetOrCsvMatrix(file: File): Promise<string[][]> {
  const lowerName = file.name.toLowerCase();
  const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');
  const buffer = await file.arrayBuffer();

  if (isExcel) {
    const wb = XLSX.read(buffer, { type: 'array', raw: false, cellText: true });
    const sheetName = wb.SheetNames.find((name) => {
      const ws = wb.Sheets[name];
      return ws && ws['!ref'];
    });
    if (!sheetName) return [];

    const sheet = wb.Sheets[sheetName];
    const ref = sheet['!ref'];
    if (!ref) return [];

    const range = XLSX.utils.decode_range(ref);
    const matrix: string[][] = [];

    for (let r = range.s.r; r <= range.e.r; r++) {
      const rowVals: string[] = [];
      let hasContent = false;
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[addr];
        let val = '';
        if (cell) {
          if (cell.t === 's') {
            // Preserve exact text (including damaged scientific notation strings like '9.19877E+11')
            val = String(cell.v ?? cell.w ?? '').trim();
          } else if (cell.t === 'n' && typeof cell.v === 'number' && Number.isFinite(cell.v)) {
            const formatted = typeof cell.w === 'string' ? cell.w.trim() : '';
            if (formatted && !/[eE][+-]?\d+/.test(formatted)) {
              // Keep formatted text (e.g. "+91 98765 43210" custom format)
              val = formatted;
            } else if (Number.isInteger(cell.v) && Math.abs(cell.v) < 1e15) {
              // Rescue intact 12-digit Excel integers (e.g. 919876543210) that General displays as 9.19877E+11
              val = String(cell.v);
            } else {
              val = formatted || String(cell.v);
            }
          } else {
            val = String(cell.w ?? cell.v ?? '').trim();
          }
        }
        if (val) hasContent = true;
        rowVals.push(val);
      }
      if (hasContent) matrix.push(rowVals);
    }

    return matrix;
  }

  // CSV / TSV handling (supports UTF-16LE / UTF-16BE Meta exports & UTF-8 BOM)
  const bytes = new Uint8Array(buffer);
  let text: string;
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    text = new TextDecoder('utf-16le').decode(bytes);
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    text = new TextDecoder('utf-16be').decode(bytes);
  } else {
    text = new TextDecoder('utf-8').decode(bytes);
  }
  text = text.replace(/^\uFEFF/, '');

  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter: '\t' | ',' = tabCount > 0 && tabCount >= commaCount ? '\t' : ',';

  return parseDelimitedText(text, delimiter);
}

function smartNormalizeRawLocation(
  rawState: string,
  rawDistrict: string,
  rawCityState = '',
): {
  state: string;
  district: string;
  stateMatched: boolean;
  districtMatched: boolean;
  rawHint: string;
} {
  let candidateState = rawState.trim();
  let candidateDistrict = rawDistrict.trim();

  // If city_state or location has "City, State" and state is empty, split cleanly
  const compositeSource = rawCityState.trim() || (!candidateState ? candidateDistrict : '');
  if (!candidateState && compositeSource && /[,/-]/.test(compositeSource)) {
    const parts = compositeSource
      .split(/[,/-]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      if (!candidateDistrict || candidateDistrict === compositeSource) {
        candidateDistrict = parts[0];
      }
      candidateState = parts[parts.length - 1];
    }
  } else if (!candidateDistrict && rawCityState.trim()) {
    candidateDistrict = rawCityState.trim();
  }

  const combinedHint = [rawDistrict, rawCityState, rawState]
    .map((s) => s.trim())
    .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
    .join(', ');

  // 1) Direct master match first
  const direct = matchMasterStateAndDistrict(candidateState, candidateDistrict);
  if (direct.stateMatched && direct.districtMatched) {
    return {
      state: direct.state,
      district: direct.district,
      stateMatched: true,
      districtMatched: true,
      rawHint: combinedHint,
    };
  }

  // 2) Try city typo dictionary across combined hint
  const lowerCombined = combinedHint.toLowerCase();
  for (const [alias, target] of Object.entries(CITY_TYPO_MAP)) {
    const re = new RegExp(`\\b${alias}\\b`, 'i');
    if (re.test(lowerCombined)) {
      const verified = matchMasterStateAndDistrict(target.state, target.district);
      if (verified.stateMatched && verified.districtMatched) {
        return {
          state: verified.state,
          district: verified.district,
          stateMatched: true,
          districtMatched: true,
          rawHint: combinedHint,
        };
      }
    }
  }

  // 3) Try state abbreviation expansion (e.g. "ap" -> "Andhra Pradesh")
  const tokens = lowerCombined.split(/[\s,/-]+/).filter(Boolean);
  for (const tok of tokens) {
    if (STATE_ABBR_MAP[tok]) {
      candidateState = STATE_ABBR_MAP[tok];
      break;
    }
  }
  const cleanedDist = candidateDistrict
    .replace(/\b(ap|mp|up|hp|uk|ua|tn|ka|mh|gj|rj|pb|hr|jk|wb|br|dl|kl|ts|tg|cg|jh|od|or|as|ch)\b/gi, '')
    .trim();
  if (cleanedDist) candidateDistrict = cleanedDist;

  const secondPass = matchMasterStateAndDistrict(candidateState, candidateDistrict);
  if (secondPass.stateMatched && secondPass.districtMatched) {
    return {
      state: secondPass.state,
      district: secondPass.district,
      stateMatched: true,
      districtMatched: true,
      rawHint: combinedHint,
    };
  }

  // 4) Reverse lookup when Meta only supplies a city/district (only if unambiguous!)
  if (!secondPass.stateMatched && candidateDistrict) {
    const unique = UNIQUE_DISTRICT_TO_STATE.get(candidateDistrict.toLowerCase());
    if (unique) {
      return {
        state: unique.state,
        district: unique.district,
        stateMatched: true,
        districtMatched: true,
        rawHint: combinedHint,
      };
    }
  }

  if (secondPass.stateMatched || secondPass.districtMatched) {
    return {
      state: secondPass.stateMatched ? secondPass.state : '',
      district: secondPass.districtMatched ? secondPass.district : '',
      stateMatched: secondPass.stateMatched,
      districtMatched: secondPass.districtMatched,
      rawHint: combinedHint,
    };
  }

  return {
    state: '',
    district: '',
    stateMatched: false,
    districtMatched: false,
    rawHint: combinedHint,
  };
}

function summarizeCleanReasons(autoCleanedRows: ParsedLeadCsvRow[]): string {
  if (autoCleanedRows.length === 0) return 'All phone numbers were already clean';
  const tags = new Set<string>();
  for (const r of autoCleanedRows) {
    const note = (r.phoneCleanNote || '').toLowerCase();
    if (note.includes('+91') || note.includes('0091') || note.includes('91')) tags.add('+91');
    if (note.includes('link')) tags.add('links');
    if (note.includes('p:')) tags.add('p:');
    if (note.includes('spaces')) tags.add('spaces');
    if (note.includes('split')) tags.add('split numbers');
    if (note.includes('leading 0')) tags.add('leading 0');
    if (note.includes('tel/prefix')) tags.add('prefixes');
  }
  const list = Array.from(tags);
  if (list.length === 0) return 'normalized to 10-digit Indian mobile';
  if (list.length === 1) return `from ${list[0]}`;
  if (list.length === 2) return `from ${list[0]} & ${list[1]}`;
  return `from ${list.slice(0, 2).join(', ')} & ${list[2]}`;
}

const SAMPLE_CSV = [
  'firm_name,contact_person,phone_number,email,state,district,platform,campaign_name,gstin,expected_order',
  'Narmada Health Agencies,Ritesh Patel,p:+91 98260 12345,ritesh@narmadahealth.in,Madhya Pradesh,Indore,fb,MP Expansion Q4,23AAACN4412M1Z5,140000',
  'Kaveri Meditech,Suresh Nair,https://wa.me/919847011223,suresh@kaverimed.in,Kerala,Ernakulam,ig,South Gastro,32AAACK8821B1Z2,115000',
  ',Alok Mishra,9839011229 / 091234-56789,alok@gangapharma.in,,vijawada ap,fb,AP Expansion,,95000',
].join('\n');

export const BulkCsvLeadsModal: React.FC<BulkCsvLeadsModalProps> = ({ isOpen, onClose }) => {
  const { leads, availableSources, checkDuplicate, bulkImportLeads, addCustomLeadSource } = useLeads();
  const { addToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState<ParsedLeadCsvRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [completeOnly, setCompleteOnly] = useState(false);
  const [defaultSheetSource, setDefaultSheetSource] = useState<LeadSource>('Bulk CSV');
  const [applyDefaultToAllRows, setApplyDefaultToAllRows] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<{
    rowNum: number;
    existingLead: Lead;
    row: ParsedLeadCsvRow;
  } | null>(null);

  const completeRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.duplicate.matchType === 'NONE' &&
          !r.invalidReason &&
          !r.merged &&
          r.firmNameConfirmed &&
          r.stateMatched &&
          r.districtMatched,
      ),
    [rows],
  );

  const pendingConfirmRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.duplicate.matchType === 'NONE' &&
          !r.invalidReason &&
          !r.merged &&
          (!r.firmNameConfirmed || !r.stateMatched || !r.districtMatched),
      ),
    [rows],
  );

  const skippedRowsCount = useMemo(
    () =>
      rows.filter(
        (r) => !r.merged && (r.duplicate.matchType !== 'NONE' || Boolean(r.invalidReason)),
      ).length,
    [rows],
  );

  const autoCleanedRows = useMemo(
    () => rows.filter((r) => r.wasAutoCleaned && !r.invalidReason),
    [rows],
  );

  const autoCleanedSummary = useMemo(
    () => summarizeCleanReasons(autoCleanedRows),
    [autoCleanedRows],
  );

  const importableRows = completeOnly ? completeRows : [...completeRows, ...pendingConfirmRows];

  if (!isOpen) return null;

  const handleDownloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'madrosc_meta_leads_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadExcelTemplate = () => {
    const bytes = buildBulkLeadsExcelTemplateUint8Array(availableSources);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'madrosc_smart_leads_template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
    addToast(
      `Downloaded Smart Excel Template with ${availableSources.length} Lead Sources in Dropdown!`,
      'success',
    );
  };

  const processFile = async (file: File) => {
    setIsParsing(true);
    try {
      const matrix = await readSpreadsheetOrCsvMatrix(file);
      if (matrix.length <= 1) {
        addToast('File is empty or contains only headers.', 'info');
        setRows([]);
        return;
      }

      const rawHeaders = matrix[0];
      const isMetaSheet = hasAnyHeader(rawHeaders, [
        'platform',
        'campaign_name',
        'ad_name',
        'adset_name',
        'form_name',
        'phone_number',
        'your_phone_number',
      ]);

      const seenPhones = new Set<string>();
      const seenGstins = new Set<string>();
      const parsed: ParsedLeadCsvRow[] = [];

      for (let i = 1; i < matrix.length; i++) {
        const vals = matrix[i];
        if (vals.every((v) => !v.trim())) continue;

        const map = buildRowFieldMap(rawHeaders, vals);

        // 1. Extract & auto-clean phone BEFORE duplicate detection
        const rawPhone = pickField(map, [
          'phone_number',
          'phone',
          'your_phone_number',
          'whatsapp_number',
          'whatsapp',
          'mobile_number',
          'mobile',
          'contact_number',
          'contact',
          'mob',
          'tel',
          'telephone',
        ]);
        const cleanedPhone = cleanIndianLeadPhone(rawPhone);
        const phone = cleanedPhone.primaryPhone || '';

        // Optional separate alternate_phone column fallback
        const rawAltCol = pickField(map, [
          'alternate_phone',
          'alt_phone',
          'secondary_phone',
          'phone_2',
          'alternate_number',
          'alternate_contact',
        ]);
        const cleanedAltCol = rawAltCol ? cleanIndianLeadPhone(rawAltCol) : null;
        const alternatePhone =
          cleanedPhone.alternatePhone ||
          (cleanedAltCol?.primaryPhone && cleanedAltCol.primaryPhone !== phone
            ? cleanedAltCol.primaryPhone
            : null);

        const gstin = normalizeGstinCode(pickField(map, ['gstin', 'gst_number', 'gst']));

        // 2. Auto-recognize Firm Name & Contact Person (including first_name + last_name)
        const rawFirm = pickField(map, [
          'firm_name',
          'company_name',
          'company',
          'business_name',
          'shop_name',
          'organization',
          'organisation',
          'agency_name',
          'medical_name',
          'store_name',
        ]);
        const firstLast = [pickField(map, ['first_name']), pickField(map, ['last_name'])]
          .filter(Boolean)
          .join(' ')
          .trim();
        const rawContact =
          pickField(map, [
            'contact_person',
            'full_name',
            'lead_name',
            'name',
            'proprietor',
            'owner_name',
          ]) || firstLast;

        let firmName = rawFirm;
        let firmNameConfirmed = Boolean(rawFirm);
        if (!firmName) {
          if (rawContact) {
            firmName = rawContact;
          } else if (/^\d{10}$/.test(phone)) {
            firmName = `Pending Firm (${phone.slice(-4)})`;
          } else {
            firmName = 'Pending Firm';
          }
          firmNameConfirmed = false;
        }
        const contactPerson = rawContact || rawFirm || 'Proprietor';

        // 3. Smart Location Resolution / raw_location_hint
        const rawState = pickField(map, ['state', 'your_state', 'region']);
        const rawDistrict = pickField(map, [
          'district',
          'city',
          'your_city',
          'city_town',
          'location',
          'your_location',
          'area',
          'town',
        ]);
        const rawCityState = pickField(map, ['city_state', 'city_and_state']);
        const loc = smartNormalizeRawLocation(rawState, rawDistrict, rawCityState);

        // 4. Smart Campaign / Source / Platform resolution (fuzzy spelling + custom sources!)
        const rawSource = pickField(map, ['lead_source', 'source', 'channel']);
        const rawPlatform = pickField(map, ['platform']);
        const resolvedSrc = resolveSmartLeadSource({
          rawSource: applyDefaultToAllRows ? defaultSheetSource : rawSource,
          rawPlatform,
          isMetaSheet,
          knownSources: availableSources,
          fallbackSource: defaultSheetSource || 'Bulk CSV',
        });
        const source = resolvedSrc.canonicalSource;
        const platformDisplay = resolvedSrc.platformDisplay;

        const baseCampaign =
          pickField(map, ['campaign_name', 'campaign', 'form_name', 'ad_name', 'adset_name']) || '';
        const campaignParts: string[] = [];
        if (platformDisplay && !baseCampaign.toLowerCase().includes(platformDisplay.split(' ')[0].toLowerCase())) {
          campaignParts.push(platformDisplay);
        }
        if (baseCampaign) campaignParts.push(baseCampaign);
        const campaignName =
          campaignParts.join(' · ') ||
          (source === 'Meta Ads' ? 'Meta Lead Ads Import' : 'Bulk Lead Import');

        // 5. Strict validation: skip only invalid/missing phones or duplicates
        let invalidReason: string | undefined;
        if (!cleanedPhone.isValid || !phone) {
          invalidReason = cleanedPhone.errorReason || 'Invalid / missing 10-digit phone';
        } else if (seenPhones.has(phone)) {
          invalidReason = 'Duplicate mobile in file';
        } else if (gstin && seenGstins.has(gstin)) {
          invalidReason = 'Duplicate GSTIN in file';
        }

        if (cleanedPhone.isValid && phone) seenPhones.add(phone);
        if (gstin) seenGstins.add(gstin);

        const duplicate = !invalidReason
          ? await checkDuplicate(phone, gstin)
          : ({ matchType: 'NONE' } as LeadDuplicateMatch);

        const execCandidate = pickField(map, ['assigned_to', 'executive', 'owner']);
        const assignedTo =
          LEAD_EXECUTIVES.find((e) => e.toLowerCase() === execCandidate.toLowerCase()) ||
          LEAD_EXECUTIVES[(i - 1) % LEAD_EXECUTIVES.length] ||
          'Unassigned';

        const email = pickField(map, ['email', 'email_address', 'work_email']);
        const rawOrder = pickField(map, ['expected_order', 'expected_first_order_value', 'budget']);

        parsed.push({
          rowNum: i + 1,
          firmName,
          firmNameConfirmed,
          contactPerson,
          phone,
          alternatePhone,
          rawPhone,
          wasAutoCleaned: cleanedPhone.wasAutoCleaned,
          phoneCleanNote: cleanedPhone.cleanNote,
          email,
          state: loc.state,
          district: loc.district,
          rawLocationHint: loc.rawHint,
          stateMatched: loc.stateMatched,
          districtMatched: loc.districtMatched,
          source,
          rawSourceInput: rawSource,
          wasSourceCorrected: resolvedSrc.wasCorrected,
          sourceCorrectionNote: resolvedSrc.correctionNote,
          isNewCustomSource: resolvedSrc.isNewCustom,
          platformDisplay,
          campaignName,
          gstin,
          expectedFirstOrderValue: Number(rawOrder.replace(/[^\d.]/g, '')) || 90000,
          assignedTo,
          duplicate,
          invalidReason,
        });
      }

      setRows(parsed);
    } catch (err: any) {
      addToast(err?.message || 'Could not parse uploaded file. Check format and retry.', 'error');
      setRows([]);
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileChange = (file?: File | null) => {
    if (!file) return;
    setFileName(file.name);
    void processFile(file);
  };

  const handleFixLocation = (rowNum: number, nextState: string, nextDistrict: string) => {
    const matched = matchMasterStateAndDistrict(nextState, nextDistrict);
    setRows((prev) =>
      prev.map((r) =>
        r.rowNum === rowNum
          ? {
              ...r,
              state: matched.state || nextState,
              district: matched.district || nextDistrict,
              stateMatched: matched.stateMatched,
              districtMatched: matched.districtMatched,
            }
          : r,
      ),
    );
  };

  const handleRowSourceChange = (rowNum: number, nextSource: LeadSource) => {
    setRows((prev) =>
      prev.map((r) =>
        r.rowNum === rowNum
          ? {
              ...r,
              source: nextSource,
              wasSourceCorrected: false,
              isNewCustomSource: !availableSources.some(
                (s) => s.toLowerCase() === nextSource.toLowerCase(),
              ),
              sourceCorrectionNote: null,
            }
          : r,
      ),
    );
  };

  const handleApplyDefaultSourceToRows = (overrideAll: boolean) => {
    setRows((prev) =>
      prev.map((r) => {
        if (!overrideAll && r.rawSourceInput) return r;
        return {
          ...r,
          source: defaultSheetSource,
          wasSourceCorrected: false,
          sourceCorrectionNote: null,
          isNewCustomSource: !availableSources.some(
            (s) => s.toLowerCase() === defaultSheetSource.toLowerCase(),
          ),
        };
      }),
    );
    addToast(
      overrideAll
        ? `Applied "${defaultSheetSource}" to all uploaded rows.`
        : `Applied "${defaultSheetSource}" to rows missing a source.`,
      'info',
    );
  };

  const handleImportValid = async () => {
    if (importableRows.length === 0) return;
    setIsImporting(true);
    try {
      const uniqueCustomSources = Array.from(
        new Set(
          importableRows
            .map((r) => String(r.source || '').trim())
            .filter(
              (s) =>
                s.length >= 2 &&
                !availableSources.some((known) => known.toLowerCase() === s.toLowerCase()),
            ),
        ),
      );
      for (const newSrc of uniqueCustomSources) {
        await addCustomLeadSource(newSrc).catch(() => {});
      }
      const payload: LeadFormData[] = importableRows.map((r) => {
        const locConfirmed = Boolean(r.stateMatched && r.districtMatched && r.state && r.district);
        return {
          firmName: r.firmName,
          firmNameConfirmed: r.firmNameConfirmed,
          contactPerson: r.contactPerson,
          phoneNormalized: r.phone,
          alternatePhone: r.alternatePhone || undefined,
          email: r.email || undefined,
          state: locConfirmed ? r.state : null,
          district: locConfirmed ? r.district : null,
          cityTown: locConfirmed ? r.district : undefined,
          locationConfirmed: locConfirmed,
          rawLocationHint: !locConfirmed && r.rawLocationHint ? r.rawLocationHint : null,
          source: r.source,
          campaignName: r.campaignName,
          businessProfile: 'Existing Pharma Distributor',
          licenseReadiness: r.gstin ? 'Verified 20B/21B + GST' : 'Applied / Under Process',
          gstin: r.gstin || undefined,
          expectedFirstOrderValue: r.expectedFirstOrderValue,
          interestedSegments: ['General'],
          assignedTo: r.assignedTo,
        };
      });
      const imported = await bulkImportLeads(payload);
      addToast(`Imported ${imported.length} lead(s) into Acquisition pipeline!`, 'success');
      setRows([]);
      setFileName('');
      onClose();
    } catch (err: any) {
      addToast(err?.message || 'Bulk lead import failed', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">
              Bulk Lead Import — Raw Meta / CSV / Excel
            </h2>
            <p className="text-xs text-muted-foreground">
              Drop untouched Facebook/Instagram CSV or Excel exports — phones auto-clean (`p:+91`, WhatsApp links, spaces &amp; splits) before duplicate checks.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadExcelTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs cursor-pointer"
              title="Downloads .xlsx workbook with a Dropdown Selector on lead_source + Sources sheet"
            >
              <FileSpreadsheet className="size-3.5" />
              Excel Template (.xlsx Dropdown)
            </button>
            <button
              type="button"
              onClick={handleDownloadSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              <Download className="size-3.5" />
              Sample CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          <div
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFileChange(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-primary bg-primary/5'
                : 'border-border bg-muted/30 hover:border-primary/60'
            }`}
          >
            <Upload className="size-6 text-primary" />
            <p className="text-sm font-semibold text-foreground">
              {fileName
                ? `Loaded: ${fileName}`
                : 'Click or drag & drop .csv, .xlsx, or .xls Meta / Lead sheet'}
            </p>
            <p className="text-xs text-muted-foreground">
              Auto-matches Meta headers (`phone_number`, `full_name`, `company_name`, `city`, `campaign_name`, `platform`) &amp; Madrosc columns
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />
          </div>

          {/* Inline Smart Source Selector & "+ Add Source" right inside Bulk Import */}
          <div className="rounded-xl border border-border bg-muted/25 p-3.5 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <SmartLeadSourcePicker
              value={defaultSheetSource}
              onChange={(nextSrc) => {
                setDefaultSheetSource(nextSrc);
              }}
              label="Sheet Default / Add New Source (Syncs to Lead Intelligence & Excel Dropdown)"
              compact
              className="flex-1 max-w-md"
            />
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyDefaultToAllRows}
                  onChange={(e) => setApplyDefaultToAllRows(e.target.checked)}
                  className="rounded border-input text-primary"
                />
                Force this source on next upload
              </label>
              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleApplyDefaultSourceToRows(true)}
                  className="rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 font-semibold text-primary hover:bg-primary/15 cursor-pointer"
                >
                  Apply to Loaded Rows
                </button>
              )}
            </div>
          </div>

          {isParsing && (
            <div className="flex items-center justify-center py-8 gap-2 text-sm text-muted-foreground">
              <Spinner className="size-5" /> Auto-cleaning phones, resolving Meta headers, checking duplicates &amp; locations...
            </div>
          )}

          {!isParsing && rows.length > 0 && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg border border-emerald-300/70 bg-emerald-50/70 p-3 dark:border-emerald-800/60 dark:bg-emerald-950/30">
                  <p className="font-semibold text-emerald-800 dark:text-emerald-300">Ready — Complete</p>
                  <p className="text-xl font-bold text-emerald-900 dark:text-emerald-200 tabular-nums">
                    {completeRows.length}
                  </p>
                  <p className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80">
                    Phone, firm &amp; district confirmed
                  </p>
                </div>
                <div className="rounded-lg border border-amber-300/70 bg-amber-50/70 p-3 dark:border-amber-800/60 dark:bg-amber-950/30">
                  <p className="font-semibold text-amber-800 dark:text-amber-300">Ready — Confirm on Call</p>
                  <p className="text-xl font-bold text-amber-900 dark:text-amber-200 tabular-nums">
                    {pendingConfirmRows.length}
                  </p>
                  <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                    Will import as Details Pending
                  </p>
                </div>
                <div className="rounded-lg border border-teal-300/70 bg-teal-50/70 p-3 dark:border-teal-800/60 dark:bg-teal-950/30">
                  <p className="flex items-center gap-1 font-semibold text-teal-800 dark:text-teal-300">
                    <Sparkles className="size-3.5" /> Auto-Cleaned Phones: {autoCleanedRows.length}
                  </p>
                  <p className="text-xl font-bold text-teal-900 dark:text-teal-200 tabular-nums">
                    {autoCleanedRows.length}
                  </p>
                  <p className="text-[10px] text-teal-800/80 dark:text-teal-300/80">
                    {autoCleanedSummary}
                  </p>
                </div>
                <div className="rounded-lg border border-rose-300/70 bg-rose-50/70 p-3 dark:border-rose-800/60 dark:bg-rose-950/30">
                  <p className="font-semibold text-rose-800 dark:text-rose-300">
                    Duplicates / Invalid Skipped
                  </p>
                  <p className="text-xl font-bold text-rose-900 dark:text-rose-200 tabular-nums">
                    {skippedRowsCount}
                  </p>
                  <p className="text-[10px] text-rose-700/80 dark:text-rose-300/80">
                    Bad/scientific phone or duplicate only
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5">Row</th>
                      <th className="px-3 py-2.5">Firm &amp; Contact</th>
                      <th className="px-3 py-2.5">Phone</th>
                      <th className="px-3 py-2.5">Source (Smart Fix)</th>
                      <th className="px-3 py-2.5">State / District (Optional Quick-Fix)</th>
                      <th className="px-3 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((r) => {
                      const stateDists = indianStatesAndDistricts[r.state] || [];
                      const hasDup = r.duplicate.matchType !== 'NONE';
                      const hasError = Boolean(r.invalidReason);
                      const needsLocFix =
                        !hasDup && !hasError && (!r.stateMatched || !r.districtMatched);
                      const needsFirmFix = !hasDup && !hasError && !r.firmNameConfirmed;

                      return (
                        <tr key={r.rowNum} className="hover:bg-muted/30">
                          <td className="px-3 py-2.5 font-mono text-muted-foreground">
                            #{r.rowNum}
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-foreground">{r.firmName || '—'}</p>
                            <p className="text-[11px] text-muted-foreground">{r.contactPerson}</p>
                            <div className="mt-0.5 flex flex-wrap gap-1">
                              {r.platformDisplay && (
                                <span className="inline-flex items-center rounded-full bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                                  {r.platformDisplay}
                                </span>
                              )}
                              {needsFirmFix && (
                                <span className="inline-flex items-center rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                  Confirm Firm on Call
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            {r.phone ? (
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-bold tabular-nums text-foreground">
                                    {r.phone}
                                  </span>
                                  {r.wasAutoCleaned && (
                                    <span
                                      title={r.phoneCleanNote || 'Auto-cleaned phone'}
                                      className="inline-flex items-center rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                                    >
                                      Auto-Cleaned
                                    </span>
                                  )}
                                </div>
                                {r.wasAutoCleaned && (
                                  <p
                                    title={r.rawPhone}
                                    className="max-w-[210px] truncate text-[10px] text-muted-foreground"
                                  >
                                    from: {r.rawPhone}
                                  </p>
                                )}
                                {r.alternatePhone && (
                                  <p className="text-[10px] font-medium tabular-nums text-sky-700 dark:text-sky-300">
                                    Alt saved: {r.alternatePhone}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <span className="font-mono text-rose-600 dark:text-rose-400">
                                  —
                                </span>
                                {r.rawPhone && (
                                  <p
                                    title={r.rawPhone}
                                    className="max-w-[210px] truncate text-[10px] text-muted-foreground"
                                  >
                                    raw: {r.rawPhone}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="space-y-1">
                              <select
                                value={r.source}
                                onChange={(e) => handleRowSourceChange(r.rowNum, e.target.value as LeadSource)}
                                className="rounded border border-input bg-background px-2 py-1 text-[11px] font-semibold text-foreground max-w-[155px]"
                              >
                                {!availableSources.includes(r.source) && (
                                  <option value={r.source}>{r.source}</option>
                                )}
                                {availableSources.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>
                              {r.wasSourceCorrected && (
                                <p
                                  title={r.sourceCorrectionNote || ''}
                                  className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300"
                                >
                                  <Sparkles className="size-2.5" />
                                  Fixed from &ldquo;{r.rawSourceInput}&rdquo;
                                </p>
                              )}
                              {r.isNewCustomSource && (
                                <span className="inline-flex items-center rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-700 dark:text-indigo-300">
                                  New Source (Will Save)
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            {needsLocFix ? (
                              <div className="space-y-1">
                                <div className="flex flex-wrap gap-1.5">
                                  <select
                                    value={r.stateMatched ? r.state : ''}
                                    onChange={(e) => handleFixLocation(r.rowNum, e.target.value, '')}
                                    className="rounded border border-amber-400 bg-background px-2 py-1 text-[11px]"
                                  >
                                    <option value="">State (optional)</option>
                                    {indianStates.map((st) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    value={r.districtMatched ? r.district : ''}
                                    onChange={(e) =>
                                      handleFixLocation(r.rowNum, r.state, e.target.value)
                                    }
                                    className="rounded border border-amber-400 bg-background px-2 py-1 text-[11px]"
                                  >
                                    <option value="">District (optional)</option>
                                    {stateDists.map((d) => (
                                      <option key={d} value={d}>
                                        {d}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                {r.rawLocationHint && (
                                  <p className="text-[10px] text-amber-700 dark:text-amber-300">
                                    Clue saved: &ldquo;{r.rawLocationHint}&rdquo;
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span>
                                {[r.district, r.state].filter(Boolean).join(', ') || '—'}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {hasError ? (
                              <span className="inline-flex items-start gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                <AlertTriangle className="size-3 shrink-0 mt-0.5" />
                                <span>{r.invalidReason}</span>
                              </span>
                            ) : r.merged ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" /> Merged &amp; SLA Reset
                              </span>
                            ) : hasDup ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300">
                                  <AlertTriangle className="size-3" />
                                  {r.duplicate.matchType === 'CLIENT'
                                    ? `Client Blocked (${r.duplicate.name})`
                                    : `Lead Match (${r.duplicate.leadCode})`}
                                </span>
                                {r.duplicate.matchType === 'LEAD' &&
                                  r.duplicate.id &&
                                  (() => {
                                    const existing = leads.find((l) => l.id === r.duplicate.id);
                                    if (!existing) return null;
                                    return (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMergeTarget({ rowNum: r.rowNum, existingLead: existing, row: r })
                                        }
                                        className="inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-700 cursor-pointer"
                                      >
                                        <GitMerge className="size-2.5" />
                                        Merge
                                      </button>
                                    );
                                  })()}
                              </div>
                            ) : needsLocFix || needsFirmFix ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
                                Confirm on Call
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" /> Complete
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/40 px-6 py-4">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-foreground">
              <input
                type="checkbox"
                checked={completeOnly}
                onChange={(e) => setCompleteOnly(e.target.checked)}
                className="rounded border-input text-primary"
              />
              Import only Complete rows
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importableRows.length === 0 || isImporting}
              onClick={handleImportValid}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
            >
              {isImporting ? <Spinner className="size-4" /> : null}
              {completeOnly
                ? `Import ${completeRows.length} Complete Leads`
                : `Import All Valid Leads (${completeRows.length} Complete + ${pendingConfirmRows.length} Pending Details)`}
            </button>
          </div>
        </div>
      </div>

      {mergeTarget && (
        <DuplicateMergeModal
          isOpen
          onClose={() => setMergeTarget(null)}
          existingLead={mergeTarget.existingLead}
          newInquiry={{
            firmName: mergeTarget.row.firmName,
            contactPerson: mergeTarget.row.contactPerson,
            phone: mergeTarget.row.phone,
            source: mergeTarget.row.source,
            district: mergeTarget.row.district || undefined,
            state: mergeTarget.row.state || undefined,
            notes: `Import Re-Inquiry (${mergeTarget.row.campaignName || 'Bulk Lead Import'})`,
          }}
          onMerged={() => {
            setRows((prev) =>
              prev.map((row) =>
                row.rowNum === mergeTarget.rowNum ? { ...row, merged: true } : row,
              ),
            );
            setMergeTarget(null);
          }}
        />
      )}
    </div>
  );
};
