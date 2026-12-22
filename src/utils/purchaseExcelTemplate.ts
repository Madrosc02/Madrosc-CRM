import * as XLSX from 'xlsx';
import type { Manufacturer } from '../types/purchase';
import {
  APPROVAL_TYPES,
  DOSAGE_FORMS,
  MANUFACTURING_SEGMENTS,
  REGULATORY_CATEGORIES,
} from './purchaseNormalization';

export const TEMPLATE_HEADER_MARKER = 'MADROSC PHARMA — MANUFACTURER APPROVAL LIST TEMPLATE';

export interface DetectedHeaderMetadata {
  detected: boolean;
  manufacturerName: string;
  plantCityState: string;
  gstin: string;
  mfgLicenseNo: string;
  defaultSegment: string;
  headerRowIndex: number; // 0-based index inside sheet_to_json({ header: 1 })
}

export function downloadApprovalTemplateXlsx(prefill?: Partial<Manufacturer> | null): void {
  const wb = XLSX.utils.book_new();

  const cityState = prefill
    ? [prefill.city, prefill.state].filter(Boolean).join(', ')
    : '';

  const sheet1Rows: (string | number)[][] = [
    [
      `${TEMPLATE_HEADER_MARKER} (Enter Company Details ONCE below; DO NOT repeat manufacturer name in salt rows)`,
    ],
    ['Manufacturer / Company Name *', prefill?.manufacturer_name || ''],
    ['Plant City & State', cityState],
    ['GSTIN', prefill?.gstin || ''],
    ['Mfg. License No.', prefill?.mfg_license_no || ''],
    ['Default Segment (Optional)', prefill?.segments?.[0] || 'General (Tabs/Caps)'],
    [],
    [
      'Composition / Salt *',
      'Dosage Form',
      'Segment',
      'Packing',
      'Approval Type',
      'Regulatory Category',
      'HSN Code',
      'Quoted Rate (INR)',
      'MOQ',
      'GST %',
      'Notes',
    ],
    [
      'Aceclofenac 100mg + Paracetamol 325mg',
      'Tablet',
      'General (Tabs/Caps)',
      '10x10 Alu-Alu',
      'State FDA',
      'Drug / Pharma',
      '3004',
      18.5,
      500,
      5,
      '[EXAMPLE — OVERWRITE OR DELETE]',
    ],
  ];

  const ws1 = XLSX.utils.aoa_to_sheet(sheet1Rows);

  // Merge title row across columns A..K
  ws1['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }];

  // Clean column widths
  ws1['!cols'] = [
    { wch: 40 }, // A: Composition / Salt
    { wch: 15 }, // B: Dosage Form / Metadata value
    { wch: 24 }, // C: Segment
    { wch: 18 }, // D: Packing
    { wch: 15 }, // E: Approval Type
    { wch: 22 }, // F: Regulatory Category
    { wch: 12 }, // G: HSN Code
    { wch: 18 }, // H: Quoted Rate (INR)
    { wch: 10 }, // I: MOQ
    { wch: 9 },  // J: GST %
    { wch: 32 }, // K: Notes
  ];

  XLSX.utils.book_append_sheet(wb, ws1, 'Approvals_Upload');

  // Sheet 2: Allowed_Segments_Guide
  const maxRows = Math.max(
    MANUFACTURING_SEGMENTS.length,
    APPROVAL_TYPES.length,
    REGULATORY_CATEGORIES.length,
    DOSAGE_FORMS.length,
    4,
  );
  const gstGuide = [
    '5% — Drugs / Medicines & Ayurvedic (HSN 3004, post-GST 2.0)',
    '0% — Exempt Lifesaving Drugs',
    '12% — Legacy / Select Formulations',
    '18% — Nutraceuticals / Cosmetics / Supplements',
  ];

  const guideRows: string[][] = [
    [
      'Allowed Manufacturing Segments',
      'Approval Types',
      'Regulatory Categories',
      'Dosage Forms',
      'GST % Guide (Post-GST 2.0)',
    ],
  ];

  for (let i = 0; i < maxRows; i += 1) {
    guideRows.push([
      MANUFACTURING_SEGMENTS[i] || '',
      APPROVAL_TYPES[i] || '',
      REGULATORY_CATEGORIES[i] || '',
      DOSAGE_FORMS[i] || '',
      gstGuide[i] || '',
    ]);
  }

  const ws2 = XLSX.utils.aoa_to_sheet(guideRows);
  ws2['!cols'] = [
    { wch: 28 },
    { wch: 18 },
    { wch: 24 },
    { wch: 18 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, ws2, 'Allowed_Segments_Guide');

  const safeSlug = prefill?.manufacturer_name
    ? `_${prefill.manufacturer_name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32)}`
    : '';
  XLSX.writeFile(wb, `Madrosc_Approval_Template${safeSlug}.xlsx`);
}

export function isExampleTemplateRow(rowObj: Record<string, unknown>): boolean {
  return Object.values(rowObj).some((v) =>
    String(v ?? '').toUpperCase().includes('[EXAMPLE'),
  );
}

const INDIAN_STATE_ABBR_TO_NAME: Record<string, string> = {
  'h.p': 'Himachal Pradesh',
  hp: 'Himachal Pradesh',
  'u.k': 'Uttarakhand',
  uk: 'Uttarakhand',
  'u.p': 'Uttar Pradesh',
  up: 'Uttar Pradesh',
  'm.p': 'Madhya Pradesh',
  mp: 'Madhya Pradesh',
  'a.p': 'Andhra Pradesh',
  ap: 'Andhra Pradesh',
  't.n': 'Tamil Nadu',
  tn: 'Tamil Nadu',
  'w.b': 'West Bengal',
  wb: 'West Bengal',
  'j&k': 'Jammu and Kashmir',
  'j.k': 'Jammu and Kashmir',
  jk: 'Jammu and Kashmir',
  pb: 'Punjab',
  hr: 'Haryana',
  ch: 'Chandigarh',
  dl: 'Delhi',
  gj: 'Gujarat',
  mh: 'Maharashtra',
  rj: 'Rajasthan',
  ka: 'Karnataka',
  kl: 'Kerala',
  ts: 'Telangana',
  cg: 'Chhattisgarh',
  jh: 'Jharkhand',
  od: 'Odisha',
  br: 'Bihar',
  as: 'Assam',
};

export function parseCityAndStateFromHeader(raw: string): {
  city: string | null;
  state: string | null;
} {
  const cleaned = (raw || '').trim();
  if (!cleaned) return { city: null, state: null };

  const parts = cleaned.split(/[,/|-]+/).map((s) => s.trim()).filter(Boolean);
  const city = parts[0] || null;
  const rawState = parts.length > 1 ? parts.slice(1).join(' ').trim() : '';

  const normalizeState = (s: string): string | null => {
    const t = s.trim();
    if (!t) return null;
    const key = t.toLowerCase().replace(/\.+$/g, '').trim();
    if (INDIAN_STATE_ABBR_TO_NAME[key]) return INDIAN_STATE_ABBR_TO_NAME[key];
    const noDots = key.replace(/\./g, '');
    if (INDIAN_STATE_ABBR_TO_NAME[noDots]) return INDIAN_STATE_ABBR_TO_NAME[noDots];
    return t;
  };

  return {
    city,
    state: rawState ? normalizeState(rawState) : null,
  };
}

function isPlaceholderMetaValue(val: string): boolean {
  const t = val.trim();
  if (!t) return true;
  if (t.startsWith('[')) return true;
  const upper = t.toUpperCase();
  return (
    upper.includes('EXAMPLE') ||
    upper.includes('ENTER COMPANY') ||
    upper.includes('TYPE HERE') ||
    upper.includes('YOUR COMPANY')
  );
}

/**
 * Inspects Rows 1-8 of a worksheet for the Madrosc Top-Header Template metadata block.
 * Backward-compatible: returns detected=false for flat sheets so existing flows work unchanged.
 */
export function parseSheetWithTopHeaderDetection(ws: XLSX.WorkSheet): {
  metadata: DetectedHeaderMetadata;
  headers: string[];
  rows: Record<string, unknown>[];
} {
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  if (aoa.length === 0) {
    return {
      metadata: {
        detected: false,
        manufacturerName: '',
        plantCityState: '',
        gstin: '',
        mfgLicenseNo: '',
        defaultSegment: '',
        headerRowIndex: 0,
      },
      headers: [],
      rows: [],
    };
  }

  // Look for the template marker or metadata labels in rows 0..5
  const topText = aoa
    .slice(0, 6)
    .map((r) => String((r as unknown[])?.[0] ?? '').trim())
    .join(' | ')
    .toUpperCase();

  const looksLikeTemplate =
    topText.includes('MADROSC PHARMA') ||
    ((topText.includes('MANUFACTURER') || topText.includes('COMPANY NAME')) &&
      (topText.includes('PLANT CITY') || topText.includes('LOCATION') || topText.includes('GSTIN')));

  if (!looksLikeTemplate) {
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    const cols = jsonRows.length > 0
      ? Object.keys(jsonRows[0]).filter((k) => k && !k.startsWith('__EMPTY'))
      : [];
    const allCols = cols.length > 0 ? cols : jsonRows.length > 0 ? Object.keys(jsonRows[0]) : [];
    return {
      metadata: {
        detected: false,
        manufacturerName: '',
        plantCityState: '',
        gstin: '',
        mfgLicenseNo: '',
        defaultSegment: '',
        headerRowIndex: 0,
      },
      headers: allCols,
      rows: jsonRows,
    };
  }

  // Safely read first non-empty, non-placeholder cell across columns B..F (indices 1..5)
  // to handle merged metadata cells like B2:E2 and B3:E3 cleanly.
  const readMetaValue = (keywords: string[]): string => {
    for (let i = 0; i < Math.min(7, aoa.length); i += 1) {
      const row = (aoa[i] || []) as unknown[];
      const label = String(row?.[0] ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (keywords.some((k) => label.includes(k))) {
        for (let c = 1; c <= 5; c += 1) {
          const rawVal = String(row?.[c] ?? '').trim();
          if (rawVal && !isPlaceholderMetaValue(rawVal)) {
            return rawVal;
          }
        }
      }
    }
    return '';
  };

  const manufacturerName = readMetaValue([
    'manufacturer / company',
    'manufacturer/company',
    'company / manufacturer',
    'company name',
    'manufacturer name',
    'manufacturer',
    'firm name',
  ]);
  const plantCityState = readMetaValue([
    'plant city',
    'city & state',
    'city/state',
    'location',
    'address',
  ]);
  const gstin = readMetaValue(['gstin']);
  const mfgLicenseNo = readMetaValue(['mfg. license', 'mfg license', 'license no', 'dl no']);
  const defaultSegment = readMetaValue(['default segment', 'segment']);

  // Find the formulation header row (typically index 7 = Row 8)
  let headerRowIndex = -1;
  for (let i = 4; i < Math.min(12, aoa.length); i += 1) {
    const row = (aoa[i] as unknown[]).map((c) => String(c ?? '').trim().toLowerCase());
    if (
      row.some((c) => c.includes('composition') || c.includes('salt')) &&
      row.filter(Boolean).length >= 3
    ) {
      headerRowIndex = i;
      break;
    }
  }
  if (headerRowIndex === -1) headerRowIndex = 7;

  const rawHeaders = ((aoa[headerRowIndex] || []) as unknown[]).map((h, idx) => {
    const cleaned = String(h ?? '').trim();
    return cleaned || `Column_${idx + 1}`;
  });

  const rows: Record<string, unknown>[] = [];
  for (let r = headerRowIndex + 1; r < aoa.length; r += 1) {
    const arr = (aoa[r] || []) as unknown[];
    const hasContent = arr.some((c) => String(c ?? '').trim() !== '');
    if (!hasContent) continue;
    const obj: Record<string, unknown> = {};
    rawHeaders.forEach((h, cIdx) => {
      obj[h] = arr[cIdx] ?? '';
    });
    if (isExampleTemplateRow(obj)) continue;
    rows.push(obj);
  }

  return {
    metadata: {
      detected: true,
      manufacturerName,
      plantCityState,
      gstin: gstin.toUpperCase(),
      mfgLicenseNo,
      defaultSegment,
      headerRowIndex,
    },
    headers: rawHeaders.filter((h) => !h.startsWith('Column_')),
    rows,
  };
}
