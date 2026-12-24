import type {
  ApprovalType,
  PurchaseColumnMap,
  PurchaseMappingFieldKey,
  RegulatoryCategory,
} from '../types/purchase';

export const MANUFACTURING_SEGMENTS: string[] = [
  'Injectables (Inj)',
  'Softgel',
  'Beta-Lactam (Beta)',
  'Non-Beta',
  'General (Tabs/Caps)',
  'Syrups / Liquids',
  'Dry Syrups',
  'Ointments / External',
  'Nutraceutical / FSSAI',
  'Ayurvedic',
  'Ophthalmic / Drops',
  'Derma',
  'Respules / Inhalers',
  'Sachets / Powders',
  'Dental / Oral Care',
];

export const CERTIFICATIONS_LIST: string[] = [
  'WHO-GMP',
  'ISO 9001',
  'FSSAI',
  'GLP',
  'GMP',
  'Ayush',
  'ISO 22000',
  'Schedule M',
];

export const DOSAGE_FORMS: string[] = [
  'Tablet',
  'Capsule',
  'Injection',
  'Softgel',
  'Syrup',
  'Dry Syrup',
  'Ointment',
  'Cream',
  'Gel',
  'Drops',
  'Sachet',
  'Powder',
  'Respule',
  'Inhaler',
  'Lotion / Soap',
  'Other',
];

export const REGULATORY_CATEGORIES: RegulatoryCategory[] = [
  'Drug / Pharma',
  'Nutraceutical / FSSAI',
  'Ayurvedic',
  'Cosmetic',
];

export const APPROVAL_TYPES: ApprovalType[] = [
  'State FDA',
  'DCGI',
  'FSSAI',
  'Ayush',
  'Cosmetic',
];

export const SCHEDULE_M_STATUSES = [
  'Verified Compliant',
  'Audit Pending',
  'Upgrade In Progress',
  'High Risk - PO Blocked',
] as const;

export const VENDOR_DEPARTMENTS = [
  'Rates & Quotation',
  'Order Follow-Up',
  'Artwork & Packaging',
  'Accounts & Billing',
  'Dispatch & Logistics',
  'QA / Regulatory',
  'Management / Owner',
] as const;

/**
 * Returns the preferred phone/WhatsApp number for a given manufacturer department
 * (e.g. 'Order Follow-Up' or 'Rates & Quotation'), falling back to primary plant phone/whatsapp.
 */
export function getPreferredVendorPhone(
  mfg: {
    department_contacts?: Array<{ department?: string; phone?: string; whatsapp?: string; name?: string }> | null;
    whatsapp?: string | null;
    phone?: string | null;
    contact_person?: string | null;
  } | null | undefined,
  preferredDepartment: 'Order Follow-Up' | 'Rates & Quotation',
  mode: 'whatsapp' | 'call' = 'whatsapp',
): { phone: string; name: string; department: string | null } {
  if (!mfg) return { phone: '', name: '', department: null };
  const contacts = Array.isArray(mfg.department_contacts) ? mfg.department_contacts : [];
  const match = contacts.find(
    (c) =>
      String(c.department || '').trim().toLowerCase() === preferredDepartment.toLowerCase() &&
      Boolean((mode === 'whatsapp' ? c.whatsapp || c.phone : c.phone || c.whatsapp)?.trim()),
  );
  if (match) {
    return {
      phone: String((mode === 'whatsapp' ? match.whatsapp || match.phone : match.phone || match.whatsapp) || '').trim(),
      name: String(match.name || '').trim(),
      department: match.department || preferredDepartment,
    };
  }
  return {
    phone: String((mode === 'whatsapp' ? mfg.whatsapp || mfg.phone : mfg.phone || mfg.whatsapp) || '').trim(),
    name: String(mfg.contact_person || '').trim(),
    department: null,
  };
}

export const PO_PRODUCTION_STAGES = [
  'PO Issued',
  'Confirmed on Mail',
  'Artwork & Cylinder Pending',
  'Artwork Approved',
  'Under Production',
  'QC / COA Ready',
  'Dispatched / Bilty',
  'GRN Received in Marg',
  'Cancelled',
] as const;

export const PO_REGULATORY_SCOPES = [
  'Drug / Pharma',
  'Nutraceutical / FSSAI',
  'Ayurvedic',
  'Mixed',
] as const;

export const GST_SLABS = [0, 5, 12, 18] as const;

export interface IndianStateGstCode {
  code: string;
  name: string;
}

export const INDIAN_STATE_GST_CODES: IndianStateGstCode[] = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

export function getGstStateCode(stateName: string | null | undefined): string {
  if (!stateName) return '';
  const target = stateName.trim().toLowerCase();
  const match = INDIAN_STATE_GST_CODES.find((s) => s.name.toLowerCase() === target);
  return match?.code ?? '';
}

/**
 * Smart Composition Normalizer
 * Keeps raw_composition untouched elsewhere; returns a clean lowercase salt key
 * stripped of pharmacopoeia tags (IP, BP, USP, Ph.Eur.), "eq. to" phrases, and extra punctuation.
 *
 * Example:
 *  "Aceclofenac IP 100mg + Paracetamol IP 325mg"
 *  -> "aceclofenac 100mg + paracetamol 325mg"
 */
export function normalizeComposition(raw: string | null | undefined): string {
  if (!raw) return '';
  let s = String(raw).toLowerCase();

  // Standardize unicode dashes/slashes/ampersands and combination connectors
  s = s
    .replace(/\u00a0/g, ' ')
    .replace(/[()[\]{}]/g, ' ')
    .replace(/\s*(?:&|\band\b|\bwith\b)\s*/g, ' + ')
    .replace(/\s*\+\s*/g, ' + ');

  // Remove pharmacopoeia standards as standalone tokens
  s = s.replace(/\b(?:i\.?p\.?|b\.?p\.?|u\.?s\.?p\.?|ph\.?\s*eur\.?|in\s*house|ih|n\.?f\.?i\.?)\b/gi, ' ');

  // Remove redundant "eq. to" / "equivalent to" noise
  s = s.replace(/\b(?:eq\.?\s*to|equivalent\s+to)\b/gi, ' ');

  // Clean commas/semicolons/colons/extra punctuation while preserving +, ., /, %
  s = s.replace(/[,;:*'"`~]+/g, ' ');

  // Normalize spacing around + and collapse multiple spaces
  s = s
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s+/g, ' ')
    .replace(/^\+\s*|\s*\+$/g, '')
    .trim();

  // Tighten unit spacing like "100 mg" -> "100mg", "5 ml" -> "5ml", "500 mcg" -> "500mcg"
  s = s.replace(/(\d+(?:\.\d+)?)\s+(mg|mcg|gm|g|ml|iu|%|w\/v|w\/w|v\/v)\b/gi, '$1$2');

  return s;
}

const DOSAGE_VARIANT_MODIFIERS: { pattern: RegExp; key: string }[] = [
  { pattern: /\bmouth\s*dissolving\b/i, key: 'mouth dissolving' },
  { pattern: /\bfilm\s*coated\b/i, key: 'film coated' },
  { pattern: /\bwith\s*lb\b/i, key: 'with lb' },
  { pattern: /\bdry\s*powder\b/i, key: 'dry powder' },
  { pattern: /\bdispersible\b/i, key: 'dispersible' },
  { pattern: /\bchewable\b/i, key: 'chewable' },
  { pattern: /\benteric\b/i, key: 'enteric' },
  { pattern: /\binjectable\b/i, key: 'injectable' },
  { pattern: /\bdt\b/i, key: 'dt' },
  { pattern: /\bsr\b/i, key: 'sr' },
  { pattern: /\ber\b/i, key: 'er' },
  { pattern: /\bcr\b/i, key: 'cr' },
  { pattern: /\bmr\b/i, key: 'mr' },
  { pattern: /\bmd\b/i, key: 'md' },
];

export function extractDosageVariantFromNotes(notes?: string | null): string {
  if (!notes) return '';
  const matched: string[] = [];
  for (const mod of DOSAGE_VARIANT_MODIFIERS) {
    if (mod.pattern.test(notes)) {
      // Avoid duplicating both "dispersible" and "dt" when written as "Dispersible tablet (DT)"
      const canonical = mod.key === 'dispersible' ? 'dt' : mod.key;
      if (!matched.includes(canonical)) {
        matched.push(canonical);
      }
    }
  }
  return matched.sort().join('+');
}

/**
 * Deterministic deduplication fingerprint for ON CONFLICT upsert safety.
 * Includes recognized dosage/release variant modifiers from Notes (e.g., DT vs Film Coated vs SR)
 * while keeping fingerprints unchanged when no variant modifier is present.
 */
export function buildDedupeFingerprint(
  manufacturerId: string,
  normalizedComposition: string,
  dosageForm?: string | null,
  packing?: string | null,
  notes?: string | null,
): string {
  const mfg = (manufacturerId || '').trim().toLowerCase();
  const comp = (normalizedComposition || '').trim().toLowerCase();
  const form = (dosageForm || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const pack = (packing || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const variant = extractDosageVariantFromNotes(notes);
  return variant ? `${mfg}|${comp}|${form}|${pack}|${variant}` : `${mfg}|${comp}|${form}|${pack}`;
}

/**
 * Multi-token initials / prefix search matcher.
 * Every space-separated token typed by the user must match a word start (or substring)
 * inside normalizedComposition or rawComposition.
 *
 * Examples:
 *  - "acec para" matches "aceclofenac 100mg + paracetamol 325mg"
 *  - "rab dom" matches "rabeprazole sodium 20mg + domperidone 30mg sr"
 *  - "cef" matches "cefixime 200mg"
 */
export function matchesInitialsQuery(
  query: string,
  normalizedComposition: string,
  rawComposition?: string | null,
): boolean {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = `${normalizedComposition || ''} ${(rawComposition || '').toLowerCase()}`;
  const words = haystack.split(/[^a-z0-9.]+/).filter(Boolean);

  return tokens.every((token) => {
    if (words.some((w) => w.startsWith(token))) return true;
    return haystack.includes(token);
  });
}

export interface MappingFieldDef {
  key: PurchaseMappingFieldKey;
  label: string;
  required?: boolean;
  hints: string[];
}

export const PURCHASE_MAPPING_FIELDS: MappingFieldDef[] = [
  {
    key: 'raw_composition',
    label: 'Composition / Salt',
    required: true,
    hints: ['composition', 'salt', 'molecule', 'generic', 'formula', 'ingredient', 'product', 'item', 'description'],
  },
  {
    key: 'dosage_form',
    label: 'Dosage Form',
    hints: ['dosage', 'form', 'type', 'category', 'tab', 'cap', 'inj'],
  },
  {
    key: 'segment',
    label: 'Segment / Section',
    hints: ['segment', 'section', 'division', 'department', 'group', 'plant'],
  },
  {
    key: 'packing',
    label: 'Packing',
    hints: ['pack', 'packing', 'pack size', 'size', 'presentation'],
  },
  {
    key: 'approval_type',
    label: 'Approval Type',
    hints: ['approval', 'license', 'lic', 'dcgi', 'fda', 'authority'],
  },
  {
    key: 'regulatory_category',
    label: 'Regulatory Category',
    hints: ['regulatory', 'reg cat', 'drug', 'fssai', 'ayush', 'nutra', 'cosmetic'],
  },
  {
    key: 'hsn_code',
    label: 'HSN Code',
    hints: ['hsn', 'sac', 'tariff'],
  },
  {
    key: 'quoted_rate',
    label: 'Quoted Rate (₹)',
    hints: ['rate', 'price', 'quote', 'cost', 'net rate', 'ex-factory', 'landing'],
  },
  {
    key: 'rate_unit',
    label: 'Rate Unit',
    hints: ['unit', 'uom', 'per'],
  },
  {
    key: 'moq',
    label: 'MOQ',
    hints: ['moq', 'min order', 'min qty', 'minimum', 'batch size', 'order qty'],
  },
  {
    key: 'gst_percent',
    label: 'GST %',
    hints: ['gst', 'tax', 'vat'],
  },
  {
    key: 'notes',
    label: 'Notes / Remarks',
    hints: ['note', 'remark', 'comment', 'spec', 'special'],
  },
];

export function autoMapExcelHeaders(
  headers: string[],
  savedMap?: PurchaseColumnMap | null,
): PurchaseColumnMap {
  const result: PurchaseColumnMap = {};
  const headerSet = new Set(headers);

  // First apply saved mapping if those headers exist in the current file
  if (savedMap && typeof savedMap === 'object') {
    for (const field of PURCHASE_MAPPING_FIELDS) {
      const savedHeader = savedMap[field.key];
      if (savedHeader && headerSet.has(savedHeader)) {
        result[field.key] = savedHeader;
      }
    }
  }

  // Fuzzy match remaining unmapped fields
  const usedHeaders = new Set<string>(Object.values(result).filter(Boolean) as string[]);
  for (const field of PURCHASE_MAPPING_FIELDS) {
    if (result[field.key]) continue;
    const found = headers.find((h) => {
      if (usedHeaders.has(h)) return false;
      const lower = h.trim().toLowerCase();
      return field.hints.some((hint) => lower === hint || lower.includes(hint));
    });
    if (found) {
      result[field.key] = found;
      usedHeaders.add(found);
    }
  }

  return result;
}

export function daysUntilExpiry(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((dt.getTime() - today.getTime()) / 86_400_000);
}

export type ExpiryStatus = 'expired' | 'expiring_soon' | 'valid' | 'missing';

export function getExpiryStatus(isoDate: string | null | undefined, thresholdDays = 60): ExpiryStatus {
  const days = daysUntilExpiry(isoDate);
  if (days === null) return 'missing';
  if (days < 0) return 'expired';
  if (days <= thresholdDays) return 'expiring_soon';
  return 'valid';
}

export function isQuoteStale(rateUpdatedAt: string | null | undefined, maxDays = 90): boolean {
  if (!rateUpdatedAt) return false;
  const dt = new Date(rateUpdatedAt);
  if (Number.isNaN(dt.getTime())) return false;
  const ageDays = (Date.now() - dt.getTime()) / 86_400_000;
  return ageDays > maxDays;
}

export function sanitizePhone(phone: string | null | undefined): string {
  return String(phone || '').replace(/[^\d]/g, '');
}

export function formatWhatsAppUrl(phone: string | null | undefined, text?: string): string | null {
  let digits = sanitizePhone(phone);
  if (!digits) return null;
  if (digits.length === 10) digits = `91${digits}`;
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${digits}${query}`;
}

export function formatTelUrl(phone: string | null | undefined): string | null {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  if (!cleaned) return null;
  return `tel:${cleaned}`;
}

export function parseNumericValue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).replace(/[₹,\s%]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function daysSinceDate(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return null;
  dt.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.floor((today.getTime() - dt.getTime()) / 86_400_000);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
  const dt = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    : new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const mo = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export function isPoDelivered(stage: string | null | undefined): boolean {
  return stage === 'GRN Received in Marg';
}

export function isPoClosed(stage: string | null | undefined): boolean {
  return stage === 'GRN Received in Marg' || stage === 'Cancelled';
}

export function isPoOverdue(po: {
  production_stage?: string | null;
  artwork_approved_at?: string | null;
  expected_delivery_date?: string | null;
}): { overdue: boolean; daysSinceArtwork: number | null; reason: string | null } {
  if (isPoClosed(po.production_stage)) {
    return { overdue: false, daysSinceArtwork: daysSinceDate(po.artwork_approved_at), reason: null };
  }
  const daysArt = daysSinceDate(po.artwork_approved_at);
  if (daysArt !== null && daysArt > 60) {
    return {
      overdue: true,
      daysSinceArtwork: daysArt,
      reason: `Artwork approved ${daysArt}d ago (>60d limit)`,
    };
  }
  const daysPastExpected = daysSinceDate(po.expected_delivery_date);
  if (daysPastExpected !== null && daysPastExpected > 0) {
    return {
      overdue: true,
      daysSinceArtwork: daysArt,
      reason: `${daysPastExpected}d past expected delivery`,
    };
  }
  return { overdue: false, daysSinceArtwork: daysArt, reason: null };
}

export function buildLocalPoNumber(existingNumbers: string[]): string {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const fyStart = month >= 4 ? year : year - 1;
  const fyEnd = fyStart + 1;
  const fyCode = `${String(fyStart).slice(-2)}${String(fyEnd).slice(-2)}`;
  const prefix = `MDR-PO-${fyCode}-`;
  let maxSeq = 0;
  for (const num of existingNumbers) {
    if (num && num.startsWith(prefix)) {
      const m = num.match(/(\d+)$/);
      if (m) {
        const val = parseInt(m[1], 10);
        if (val > maxSeq) maxSeq = val;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export const ACTIVE_PIPELINE_STAGES = [
  'PO Issued',
  'Confirmed on Mail',
  'Artwork & Cylinder Pending',
  'Artwork Approved',
  'Under Production',
  'QC / COA Ready',
  'Dispatched / Bilty',
] as const;

export const SHORT_STAGE_LABELS: Record<string, string> = {
  'PO Issued': 'PO Issued',
  'Confirmed on Mail': 'Mail Confirmed',
  'Artwork & Cylinder Pending': 'Artwork Pending',
  'Artwork Approved': 'Artwork Approved',
  'Under Production': 'Under Production',
  'QC / COA Ready': 'QC / COA Ready',
  'Dispatched / Bilty': 'Dispatched / Bilty',
  'GRN Received in Marg': 'GRN Received',
  Cancelled: 'Cancelled',
};

export function computePaymentStatus(
  grandTotal: number,
  advancePaid: number,
): 'Unpaid' | 'Advance Paid' | 'Partially Paid' | 'Fully Paid' {
  const total = Number(grandTotal) || 0;
  const paid = Math.max(0, Number(advancePaid) || 0);
  if (paid <= 0) return 'Unpaid';
  if (total > 0 && paid >= total - 1) return 'Fully Paid';
  if (total > 0 && paid / total <= 0.45) return 'Advance Paid';
  return 'Partially Paid';
}

export function getCurrentIndianFyBounds(): { startIso: string; endIso: string; label: string } {
  const now = new Date();
  const m = now.getMonth() + 1;
  const y = now.getFullYear();
  const fyStart = m >= 4 ? y : y - 1;
  const fyEnd = fyStart + 1;
  return {
    startIso: `${fyStart}-04-01`,
    endIso: `${fyEnd}-03-31`,
    label: `FY ${String(fyStart).slice(-2)}-${String(fyEnd).slice(-2)}`,
  };
}

export function isDateInCurrentMonth(isoDate: string | null | undefined): boolean {
  if (!isoDate) return false;
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return isoDate.startsWith(ym);
}

export function isArrivingWithinDays(
  po: {
    production_stage?: string | null;
    expected_delivery_date?: string | null;
  },
  maxDays = 14,
): boolean {
  if (isPoClosed(po.production_stage)) return false;
  if (po.production_stage === 'Dispatched / Bilty') return true;
  const days = daysUntilExpiry(po.expected_delivery_date);
  return days !== null && days >= 0 && days <= maxDays;
}

export function findLastPoUnitRate(
  purchaseOrders: Array<{
    id: string;
    po_date: string;
    po_number: string;
    deleted_at?: string | null;
    production_stage?: string | null;
    items?: Array<{
      brand_name?: string | null;
      composition?: string | null;
      unit_rate?: number | null;
    }>;
  }>,
  params: {
    excludePoId?: string | null;
    brandName?: string;
    composition?: string;
  },
): { unitRate: number; poNumber: string; poDate: string } | null {
  const targetBrand = (params.brandName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const targetComp = normalizeComposition(params.composition || '');
  if (!targetBrand && !targetComp) return null;

  const sorted = [...purchaseOrders]
    .filter(
      (po) =>
        po.id !== params.excludePoId &&
        !po.deleted_at &&
        po.production_stage !== 'Cancelled',
    )
    .sort((a, b) => (b.po_date || '').localeCompare(a.po_date || ''));

  for (const po of sorted) {
    for (const it of po.items || []) {
      const rate = Number(it.unit_rate) || 0;
      if (rate <= 0) continue;
      const b = (it.brand_name || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const c = normalizeComposition(it.composition || '');
      if (
        (targetBrand && targetBrand.length >= 3 && b === targetBrand) ||
        (targetComp && targetComp.length >= 6 && c === targetComp)
      ) {
        return { unitRate: rate, poNumber: po.po_number, poDate: po.po_date };
      }
    }
  }
  return null;
}
