import * as XLSX from 'xlsx';

export const CORE_DEFAULT_LEAD_SOURCES = [
  'Meta Ads',
  'IndiaMART',
  'PharmaHopers',
  'TradeIndia',
  'Google Ads',
  'WhatsApp',
  'JustDial',
  'Pharma Expo',
  'LinkedIn',
  'Website',
  'Referral',
  'Walk-In / Direct',
  'Bulk CSV',
] as const;

export interface SmartSourceResolution {
  canonicalSource: string;
  rawInput: string;
  wasCorrected: boolean;
  isNewCustom: boolean;
  correctionNote: string | null;
  platformDisplay: string | null;
}

const EXACT_ALIAS_MAP: Record<string, { canonical: string; platform?: string }> = {
  meta: { canonical: 'Meta Ads' },
  metaads: { canonical: 'Meta Ads' },
  metaad: { canonical: 'Meta Ads' },
  metaleads: { canonical: 'Meta Ads' },
  fb: { canonical: 'Meta Ads', platform: 'Facebook Ads' },
  fbads: { canonical: 'Meta Ads', platform: 'Facebook Ads' },
  facebook: { canonical: 'Meta Ads', platform: 'Facebook Ads' },
  facebookads: { canonical: 'Meta Ads', platform: 'Facebook Ads' },
  facbook: { canonical: 'Meta Ads', platform: 'Facebook Ads' },
  fecbook: { canonical: 'Meta Ads', platform: 'Facebook Ads' },
  fcebook: { canonical: 'Meta Ads', platform: 'Facebook Ads' },
  ig: { canonical: 'Meta Ads', platform: 'Instagram Ads' },
  insta: { canonical: 'Meta Ads', platform: 'Instagram Ads' },
  instagram: { canonical: 'Meta Ads', platform: 'Instagram Ads' },
  instgram: { canonical: 'Meta Ads', platform: 'Instagram Ads' },
  instagramads: { canonical: 'Meta Ads', platform: 'Instagram Ads' },
  indiamart: { canonical: 'IndiaMART' },
  indiamrt: { canonical: 'IndiaMART' },
  indaimart: { canonical: 'IndiaMART' },
  idiamart: { canonical: 'IndiaMART' },
  indiamartportal: { canonical: 'IndiaMART' },
  imart: { canonical: 'IndiaMART' },
  pharmahopers: { canonical: 'PharmaHopers' },
  pharmahoper: { canonical: 'PharmaHopers' },
  pharmahopper: { canonical: 'PharmaHopers' },
  pharmahoppers: { canonical: 'PharmaHopers' },
  pharmahoopers: { canonical: 'PharmaHopers' },
  farmahopers: { canonical: 'PharmaHopers' },
  farmahoper: { canonical: 'PharmaHopers' },
  tradeindia: { canonical: 'TradeIndia' },
  tradeinda: { canonical: 'TradeIndia' },
  trdaeindia: { canonical: 'TradeIndia' },
  tardeindia: { canonical: 'TradeIndia' },
  google: { canonical: 'Google Ads' },
  googlead: { canonical: 'Google Ads' },
  googleads: { canonical: 'Google Ads' },
  gogleads: { canonical: 'Google Ads' },
  googelads: { canonical: 'Google Ads' },
  adwords: { canonical: 'Google Ads' },
  googleadwords: { canonical: 'Google Ads' },
  whatsapp: { canonical: 'WhatsApp' },
  watsapp: { canonical: 'WhatsApp' },
  whatsap: { canonical: 'WhatsApp' },
  wa: { canonical: 'WhatsApp' },
  justdial: { canonical: 'JustDial' },
  justdail: { canonical: 'JustDial' },
  jstdaial: { canonical: 'JustDial' },
  jd: { canonical: 'JustDial' },
  expo: { canonical: 'Pharma Expo' },
  pharmaexpo: { canonical: 'Pharma Expo' },
  medicalexpo: { canonical: 'Pharma Expo' },
  exhibition: { canonical: 'Pharma Expo' },
  linkedin: { canonical: 'LinkedIn' },
  linkdin: { canonical: 'LinkedIn' },
  linkedn: { canonical: 'LinkedIn' },
  website: { canonical: 'Website' },
  web: { canonical: 'Website' },
  webiste: { canonical: 'Website' },
  websit: { canonical: 'Website' },
  wbsite: { canonical: 'Website' },
  landingpage: { canonical: 'Website' },
  referral: { canonical: 'Referral' },
  referal: { canonical: 'Referral' },
  refferal: { canonical: 'Referral' },
  refarral: { canonical: 'Referral' },
  refer: { canonical: 'Referral' },
  walkindirect: { canonical: 'Walk-In / Direct' },
  walkin: { canonical: 'Walk-In / Direct' },
  direct: { canonical: 'Walk-In / Direct' },
  directvisit: { canonical: 'Walk-In / Direct' },
  fieldvisit: { canonical: 'Walk-In / Direct' },
  bulkcsv: { canonical: 'Bulk CSV' },
  csv: { canonical: 'Bulk CSV' },
  excel: { canonical: 'Bulk CSV' },
  excelimport: { canonical: 'Bulk CSV' },
};

const ACRONYM_KEEP = new Set(['B2B', 'IVR', 'SMS', 'OPD', 'API', 'CSV', 'SEO', 'CRM', 'PCD', 'AI']);

function compactKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function cleanCustomSourceLabel(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .split(/\s+/)
    .map((word) => {
      const upper = word.toUpperCase();
      if (ACRONYM_KEEP.has(upper)) return upper;
      if (word.includes('/')) {
        return word
          .split('/')
          .map((p) => (p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : ''))
          .join(' / ')
          .replace(/\s+\/\s+/g, ' / ');
      }
      if (/^[A-Z0-9]{2,5}$/.test(word) && word.length <= 4) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 60)
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const s = a;
  const t = b;
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

export function mergeAllLeadSources(...lists: Array<ReadonlyArray<string | null | undefined>>): string[] {
  const seen = new Map<string, string>();
  const push = (val?: string | null) => {
    const trimmed = String(val || '').trim();
    if (!trimmed || trimmed.length < 2) return;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  };

  for (const s of CORE_DEFAULT_LEAD_SOURCES) push(s);
  for (const list of lists) {
    for (const item of list) push(item);
  }
  return Array.from(seen.values());
}

export function findFuzzyKnownSource(
  rawInput: string,
  knownSources: string[],
): string | null {
  const compact = compactKey(rawInput);
  if (compact.length < 4) return null;

  let bestSource: string | null = null;
  let bestDist = Infinity;

  for (const candidate of knownSources) {
    const candCompact = compactKey(candidate);
    if (!candCompact) continue;
    const maxAllowed = Math.min(compact.length, candCompact.length) >= 6 ? 2 : 1;
    const dist = levenshteinDistance(compact, candCompact);
    if (dist > 0 && dist <= maxAllowed && dist < bestDist) {
      bestDist = dist;
      bestSource = candidate;
    }
  }
  return bestSource;
}

/**
 * Resolves any user-typed, Meta-sheet, or CSV/Excel source string:
 * 1. Exact match against known sources (built-in + custom CRM sources)
 * 2. Common abbreviations & spelling variants (fb/ig/indiamrt/pharmahoper/refferal/gogle)
 * 3. Levenshtein fuzzy typo correction against all known sources
 * 4. Clean Title-Cased new custom source (so Lead Intelligence tracks it dynamically)
 */
export function resolveSmartLeadSource(params: {
  rawSource?: string | null;
  rawPlatform?: string | null;
  isMetaSheet?: boolean;
  knownSources?: string[];
  fallbackSource?: string;
}): SmartSourceResolution {
  const known = mergeAllLeadSources(params.knownSources || []);
  const rawPlatform = String(params.rawPlatform || '').trim();
  const platformLower = rawPlatform.toLowerCase();

  let platformDisplay: string | null = null;
  if (platformLower === 'fb' || platformLower.includes('facebook')) {
    platformDisplay = 'Facebook Ads';
  } else if (platformLower === 'ig' || platformLower.includes('instagram')) {
    platformDisplay = 'Instagram Ads';
  } else if (platformLower.includes('meta')) {
    platformDisplay = 'Meta Ads';
  }

  const rawTrimmed = String(params.rawSource || '').trim();
  if (!rawTrimmed) {
    if (platformDisplay || params.isMetaSheet) {
      return {
        canonicalSource: 'Meta Ads',
        rawInput: '',
        wasCorrected: false,
        isNewCustom: false,
        correctionNote: null,
        platformDisplay,
      };
    }
    return {
      canonicalSource: params.fallbackSource || 'Bulk CSV',
      rawInput: '',
      wasCorrected: false,
      isNewCustom: false,
      correctionNote: null,
      platformDisplay: null,
    };
  }

  const lower = rawTrimmed.toLowerCase();
  const exactKnown = known.find((k) => k.toLowerCase() === lower);
  if (exactKnown) {
    return {
      canonicalSource: exactKnown,
      rawInput: rawTrimmed,
      wasCorrected: exactKnown !== rawTrimmed,
      isNewCustom: false,
      correctionNote: exactKnown !== rawTrimmed ? `"${rawTrimmed}" -> ${exactKnown}` : null,
      platformDisplay,
    };
  }

  // Fuzzy compact / alias lookup
  const compact = compactKey(rawTrimmed);
  const exactCompactKnown = known.find((k) => compactKey(k) === compact);
  if (exactCompactKnown) {
    return {
      canonicalSource: exactCompactKnown,
      rawInput: rawTrimmed,
      wasCorrected: true,
      isNewCustom: false,
      correctionNote: `"${rawTrimmed}" -> ${exactCompactKnown}`,
      platformDisplay,
    };
  }

  const aliasHit = EXACT_ALIAS_MAP[compact];
  if (aliasHit) {
    return {
      canonicalSource: aliasHit.canonical,
      rawInput: rawTrimmed,
      wasCorrected: aliasHit.canonical !== rawTrimmed,
      isNewCustom: false,
      correctionNote:
        aliasHit.canonical !== rawTrimmed ? `Auto-corrected "${rawTrimmed}" -> ${aliasHit.canonical}` : null,
      platformDisplay: platformDisplay || aliasHit.platform || null,
    };
  }

  // Check fuzzy match against all known sources (including user-added custom sources)
  const fuzzyKnown = findFuzzyKnownSource(rawTrimmed, known);
  if (fuzzyKnown) {
    return {
      canonicalSource: fuzzyKnown,
      rawInput: rawTrimmed,
      wasCorrected: true,
      isNewCustom: false,
      correctionNote: `Spelling corrected "${rawTrimmed}" -> ${fuzzyKnown}`,
      platformDisplay,
    };
  }

  // Check fuzzy match against alias keys (e.g. "Indiamrt", "Pharmahoper")
  const aliasKeys = Object.keys(EXACT_ALIAS_MAP).filter((k) => k.length >= 5);
  let bestAliasMatch: { key: string; dist: number } | null = null;
  if (compact.length >= 5) {
    for (const key of aliasKeys) {
      const dist = levenshteinDistance(compact, key);
      if (dist <= 2 && (!bestAliasMatch || dist < bestAliasMatch.dist)) {
        bestAliasMatch = { key, dist };
      }
    }
  }
  if (bestAliasMatch) {
    const target = EXACT_ALIAS_MAP[bestAliasMatch.key];
    return {
      canonicalSource: target.canonical,
      rawInput: rawTrimmed,
      wasCorrected: true,
      isNewCustom: false,
      correctionNote: `Spelling corrected "${rawTrimmed}" -> ${target.canonical}`,
      platformDisplay: platformDisplay || target.platform || null,
    };
  }

  // Valid genuinely new custom source!
  const cleanedNew = cleanCustomSourceLabel(rawTrimmed);
  return {
    canonicalSource: cleanedNew || params.fallbackSource || 'Bulk CSV',
    rawInput: rawTrimmed,
    wasCorrected: cleanedNew !== rawTrimmed,
    isNewCustom: Boolean(cleanedNew),
    correctionNote: cleanedNew ? `New source: ${cleanedNew}` : null,
    platformDisplay,
  };
}

/**
 * Generates an Excel (.xlsx) import template with a genuine OOXML Dropdown
 * List on the `lead_source` column (G2:G500) referencing Sheet 2 (`Sources`).
 * `showErrorMessage="0"` allows both zero-typo dropdown picking AND typing a custom source.
 */
export function buildBulkLeadsExcelTemplateUint8Array(knownSources: string[]): Uint8Array {
  const sources = mergeAllLeadSources(knownSources);

  const wb = XLSX.utils.book_new();
  const headers = [
    'firm_name',
    'contact_person',
    'phone_number',
    'email',
    'state',
    'district',
    'lead_source',
    'campaign_name',
    'gstin',
    'expected_order',
  ];
  const sampleRows = [
    [
      'Narmada Health Agencies',
      'Ritesh Patel',
      '9826012345',
      'ritesh@narmadahealth.in',
      'Madhya Pradesh',
      'Indore',
      sources[0] || 'Meta Ads',
      'MP Expansion Q4',
      '23AAACN4412M1Z5',
      140000,
    ],
    [
      'Kaveri Meditech',
      'Suresh Nair',
      '9847011223',
      'suresh@kaverimed.in',
      'Kerala',
      'Ernakulam',
      sources[1] || 'IndiaMART',
      'South Gastro',
      '32AAACK8821B1Z2',
      115000,
    ],
    [
      'Ganga Pharma Distributors',
      'Alok Mishra',
      '9839011229',
      'alok@gangapharma.in',
      'Andhra Pradesh',
      'NTR',
      'Google Ads',
      'PCD Search India',
      '',
      95000,
    ],
  ];

  const wsMain = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
  wsMain['!cols'] = [
    { wch: 28 },
    { wch: 20 },
    { wch: 16 },
    { wch: 24 },
    { wch: 18 },
    { wch: 18 },
    { wch: 22 }, // Column G: lead_source
    { wch: 22 },
    { wch: 18 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMain, 'Leads_Import');

  const sourceSheetRows: Array<[string]> = [['Available_Lead_Sources'], ...sources.map((s): [string] => [s])];
  const wsSources = XLSX.utils.aoa_to_sheet(sourceSheetRows);
  wsSources['!cols'] = [{ wch: 30 }];
  XLSX.utils.book_append_sheet(wb, wsSources, 'Sources');

  const rawArray = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  try {
    const pkg = XLSX.CFB.read(rawArray, { type: 'array' });
    const fileIndex = pkg.FileIndex as Array<{ name?: string; content: Uint8Array; size: number }>;
    const sheetIdx = fileIndex.findIndex((f) => Boolean(f && f.name === 'sheet1.xml'));
    if (sheetIdx >= 0 && fileIndex[sheetIdx]) {
      const xmlStr = new TextDecoder().decode(new Uint8Array(fileIndex[sheetIdx].content));
      const maxSourceRow = Math.max(60, sources.length + 25);
      const dvXml = `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="0" showInputMessage="1" promptTitle="Lead Source" prompt="Pick from dropdown to prevent typos, or type a new source name." sqref="G2:G500"><formula1>Sources!$A$2:$A$${maxSourceRow}</formula1></dataValidation></dataValidations>`;

      let patchedXml = xmlStr;
      if (xmlStr.includes('<ignoredErrors')) {
        patchedXml = xmlStr.replace('<ignoredErrors', `${dvXml}<ignoredErrors`);
      } else if (xmlStr.includes('<pageMargins')) {
        patchedXml = xmlStr.replace('<pageMargins', `${dvXml}<pageMargins`);
      } else {
        patchedXml = xmlStr.replace('</worksheet>', `${dvXml}</worksheet>`);
      }

      const encoded = new TextEncoder().encode(patchedXml);
      fileIndex[sheetIdx].content = encoded;
      fileIndex[sheetIdx].size = encoded.length;
      const rebuilt = XLSX.CFB.write(pkg, { type: 'array', fileType: 'zip' });
      return new Uint8Array(rebuilt);
    }
  } catch {
    // Fallback cleanly to standard XLSX without breaking download
  }

  return rawArray;
}
