import type { PackagingArtworkStatus, Product, ProductLifecycleTag } from '../types';

export type DosageForm =
  | 'Tablets'
  | 'Capsules'
  | 'Syrups'
  | 'Injectables'
  | 'Ointments'
  | 'Nutraceuticals';

export type StockExpiryStatus = 'In Stock' | 'Low Stock' | 'Near-Expiry Push';

export interface ProductBatchInfo {
  batchNo: string;
  mfgDate: string;
  expiryDate: string;
  daysToExpiry: number;
  totalShelfLifeDays: number;
  remainingShelfLifePct: number;
  boxesAvailable: number;
}

export interface PcdProductOverride {
  dosageForm?: DosageForm;
  ptr?: number;
  pts?: number;
  netPcdRate?: number;
  landingCost?: number;
  gstPercentage?: number;
  schemeLabel?: string;
  stockBoxes?: number;
  batchNo?: string;
  expiryDate?: string;
  vendorName?: string;
  batchMoq?: number;
  leadTimeDays?: number;
  safetyStockDays?: number;
  artworkStatus?: PackagingArtworkStatus;
  clinicalUses?: string[];
  lifecycleTag?: ProductLifecycleTag;
  peakSeasonMonths?: string[];
}

export interface PcdUnitEconomics {
  dosageForm: DosageForm;
  mrp: number;
  gstPercentage: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  ptr: number;
  pts: number;
  netPcdRate: number;
  schemeLabel: string;
  schemeDilutionPct: number;
  effectiveNetRealization: number;
  landingCost: number;
  netMarginAmount: number;
  netMarginPercent: number;
  availableBoxes: number;
  dailyVelocity: number;
  daysOfCover: number;
  nearestExpiryDays: number;
  isNearExpiry: boolean;
  isLowStock: boolean;
  stockStatus: StockExpiryStatus;
  batches: ProductBatchInfo[]; // Sorted FEFO (First-Expiry, First-Out)
  // Procurement & 90-Day Reorder Engine
  vendorName: string;
  batchMoq: number;
  leadTimeDays: number;
  safetyStockDays: number;
  safetyStockBoxes: number;
  reorderPointBoxes: number;
  needsReorderIndent: boolean;
  indent90DayQty: number;
  artworkStatus: PackagingArtworkStatus;
  // Lifecycle & Clinical Pitch
  clinicalUses: string[];
  lifecycleTag: ProductLifecycleTag;
  peakSeasonMonths: string[];
}

const OVERRIDES_STORAGE_KEY = 'madrosc_pcd_product_overrides_v1';

export function loadPcdProductOverrides(): Record<string, PcdProductOverride> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePcdProductOverride(productId: string, patch: PcdProductOverride): void {
  if (typeof window === 'undefined' || !productId) return;
  try {
    const all = loadPcdProductOverrides();
    all[productId] = { ...(all[productId] || {}), ...patch };
    window.localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveBulkPcdOverrides(productIds: string[], patch: PcdProductOverride): void {
  if (typeof window === 'undefined' || productIds.length === 0) return;
  try {
    const all = loadPcdProductOverrides();
    for (const id of productIds) {
      all[id] = { ...(all[id] || {}), ...patch };
    }
    window.localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

export function inferDosageForm(product: Pick<Product, 'packing' | 'composition' | 'segment' | 'brandName'>): DosageForm {
  const seg = (product.segment || '').toLowerCase();
  const pack = (product.packing || '').toLowerCase();
  const comp = (product.composition || '').toLowerCase();
  const brand = (product.brandName || '').toLowerCase();
  const text = `${seg} ${pack} ${comp} ${brand}`;

  if (seg.includes('nutra') || seg.includes('nutri') || comp.includes('multivitamin') || comp.includes('lycopene')) {
    return 'Nutraceuticals';
  }
  if (text.includes('inj') || text.includes('vial') || text.includes('ampoule') || text.includes('infusion')) {
    return 'Injectables';
  }
  if (text.includes('syp') || text.includes('syrup') || text.includes('susp') || text.includes('bottle') || /\d+\s*ml/.test(text) || text.includes('drops')) {
    return 'Syrups';
  }
  if (text.includes('cream') || text.includes('gel') || text.includes('ointment') || text.includes('tube') || text.includes('lotion')) {
    return 'Ointments';
  }
  if (text.includes('cap') || text.includes('softgel')) {
    return 'Capsules';
  }
  return 'Tablets';
}

export function parseSchemeDilutionPct(schemeLabel?: string | null): number {
  const s = (schemeLabel || '').trim();
  if (!s || /net/i.test(s)) return 0;
  const pctMatch = /^(\d+(?:\.\d+)?)\s*%/.exec(s);
  if (pctMatch) {
    return Math.min(90, Math.max(0, Math.round(Number(pctMatch[1]) * 10) / 10));
  }
  const match = /(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)/.exec(s);
  if (!match) return 0;
  const paid = Number(match[1]);
  const free = Number(match[2]);
  if (!Number.isFinite(paid) || !Number.isFinite(free) || paid + free <= 0) return 0;
  return Math.round((free / (paid + free)) * 1000) / 10;
}

export function resolvePcdGstPercentage(product: Pick<Product, 'hsnCode' | 'segment' | 'gstPercentage'>): number {
  const hsn = (product.hsnCode || '').trim();
  const seg = (product.segment || '').toLowerCase();
  if (hsn.startsWith('2106') || seg.includes('nutra') || seg.includes('nutri')) return 18;
  if (hsn.startsWith('3004')) return 5;
  return Number.isFinite(Number(product.gstPercentage)) ? Number(product.gstPercentage) : 5;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function addDaysIso(baseDate: Date, days: number): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computePcdPricingBreakdown(params: {
  mrp: number;
  ptr: number;
  pts: number;
  netPcdRate: number;
  landingCost: number;
  gstPercentage: number;
  schemeLabel: string;
}) {
  const mrp = Math.max(0, Number(params.mrp) || 0);
  const gstPercentage = Math.max(0, Number(params.gstPercentage) || 0);
  const ptr = Math.max(0, Number(params.ptr) || 0);
  const pts = Math.max(0, Number(params.pts) || 0);
  const netPcdRate = Math.max(0, Number(params.netPcdRate) || 0);
  const landingCost = Math.max(0, Number(params.landingCost) || 0);
  const schemeDilutionPct = parseSchemeDilutionPct(params.schemeLabel);
  const effectiveNetRealization = Math.round(netPcdRate * (1 - schemeDilutionPct / 100) * 100) / 100;
  const netMarginAmount = Math.round((effectiveNetRealization - landingCost) * 100) / 100;
  const netMarginPercent =
    effectiveNetRealization > 0
      ? Math.round((netMarginAmount / effectiveNetRealization) * 1000) / 10
      : 0;

  return {
    mrp,
    gstPercentage,
    cgstRate: Math.round((gstPercentage / 2) * 10) / 10,
    sgstRate: Math.round((gstPercentage / 2) * 10) / 10,
    igstRate: gstPercentage,
    ptr,
    pts,
    netPcdRate,
    schemeLabel: params.schemeLabel || 'Net Rate',
    schemeDilutionPct,
    effectiveNetRealization,
    landingCost,
    netMarginAmount,
    netMarginPercent,
  };
}

export type MarginGuardrailTier = 'rep-approved' | 'manager-approval' | 'floor-locked';

export function simulateDealDeskScheme(params: {
  netPcdRate: number;
  landingCost: number;
  schemePreset: 'Net Rate' | '10+1' | '10+2' | '5+1' | 'Custom';
  customDiscountPct?: number;
}) {
  const netPcdRate = Math.max(0, Number(params.netPcdRate) || 0);
  const landingCost = Math.max(0, Number(params.landingCost) || 0);
  const dilutionPct =
    params.schemePreset === 'Custom'
      ? Math.min(80, Math.max(0, Number(params.customDiscountPct) || 0))
      : parseSchemeDilutionPct(params.schemePreset);

  const effectiveNetRate = Math.round(netPcdRate * (1 - dilutionPct / 100) * 100) / 100;
  const netMarginAmount = Math.round((effectiveNetRate - landingCost) * 100) / 100;
  const netMarginPercent =
    effectiveNetRate > 0 ? Math.round((netMarginAmount / effectiveNetRate) * 1000) / 10 : 0;

  let guardrailTier: MarginGuardrailTier = 'rep-approved';
  let guardrailLabel = 'Rep Approved (>30%)';
  if (netMarginPercent < 20) {
    guardrailTier = 'floor-locked';
    guardrailLabel = 'Floor Locked (<20% Min Margin)';
  } else if (netMarginPercent <= 30) {
    guardrailTier = 'manager-approval';
    guardrailLabel = 'Manager Approval Required (20–30%)';
  }

  return {
    schemeLabel: params.schemePreset === 'Custom' ? `${dilutionPct.toFixed(1)}% Off` : params.schemePreset,
    dilutionPct,
    effectiveNetRate,
    netMarginAmount,
    netMarginPercent,
    guardrailTier,
    guardrailLabel,
  };
}

const DEFAULT_SCHEMES = ['10+1', '10+2', '10+1', 'Net Rate', '5+1', '10+2', '10+1', '10+2'] as const;
const DEFAULT_VENDORS = [
  'SJS Pharma Pvt. Ltd. (Baddi)',
  'Biogenetic Formulations (Baddi)',
  'Akums Drugs & Pharma (Haridwar)',
  'Scot Derma Formulations (Panchkula)',
  'tirupati Lifesciences (Paonta Sahib)',
] as const;
const ARTWORK_CYCLE: PackagingArtworkStatus[] = [
  'Market Ready',
  'Market Ready',
  'Market Ready',
  'Artwork Approval',
  'Under Printing',
];

export function inferClinicalUsesAndLifecycle(product: Pick<Product, 'brandName' | 'composition' | 'segment' | 'createdAt' | 'clinicalUses' | 'lifecycleTag' | 'peakSeasonMonths'>): {
  clinicalUses: string[];
  lifecycleTag: ProductLifecycleTag;
  peakSeasonMonths: string[];
} {
  const txt = `${product.brandName} ${product.composition} ${product.segment || ''}`.toLowerCase();

  let clinicalUses: string[] = [];
  if (product.clinicalUses && product.clinicalUses.length > 0) {
    clinicalUses = product.clinicalUses;
  } else if (txt.includes('cef') || txt.includes('azith') || txt.includes('amox') || txt.includes('clav') || txt.includes('antibio')) {
    clinicalUses = [
      'Upper & lower respiratory tract infections (URTI / LRTI)',
      'Typhoid, enteric fever & acute bacterial ENT infections',
      'Uncomplicated urinary & soft-tissue infections',
    ];
  } else if (txt.includes('panto') || txt.includes('rab') || txt.includes('panmad') || txt.includes('gastro') || txt.includes('dsr')) {
    clinicalUses = [
      'GERD, erosive esophagitis & chronic acid reflux relief',
      'NSAID / antibiotic co-prescription gastric mucosal protection',
      'Non-ulcer dyspepsia, morning bloating & nausea control',
    ];
  } else if (txt.includes('telmi') || txt.includes('amlod') || txt.includes('rosuva') || txt.includes('atorva') || txt.includes('cardio')) {
    clinicalUses = [
      '24-hour Stage I/II hypertension & cardio-renal protection',
      'Dyslipidemia & atherosclerotic plaque stabilization',
      'High-compliance once-daily chronic refill therapy',
    ];
  } else if (txt.includes('metform') || txt.includes('glime') || txt.includes('sitaglip') || txt.includes('diab')) {
    clinicalUses = [
      'Type-2 diabetes fasting & post-prandial glycemic control',
      'Low hypoglycemia risk insulin-sensitizing combination',
      'Steady 30-day chronic refill demand across GP & Diabetology',
    ];
  } else if (txt.includes('aceclo') || txt.includes('diclo') || txt.includes('pregab') || txt.includes('methyl') || txt.includes('ortho')) {
    clinicalUses = [
      'Osteoarthritis, cervical spondylosis & musculoskeletal pain',
      'Neuropathic radiculopathy & post-op inflammation relief',
      'Fast onset analgesic-muscle relaxant synergy',
    ];
  } else if (txt.includes('pedi') || txt.includes('drop') || txt.includes('syp') || txt.includes('monteluk')) {
    clinicalUses = [
      'Pediatric allergic rhinitis, cough & seasonal bronchitis',
      'Palatable child-friendly dosing with high parent compliance',
      'Monsoon & winter OPD prescription spike line',
    ];
  } else if (txt.includes('derm') || txt.includes('ketoc') || txt.includes('itras') || txt.includes('cream') || txt.includes('lotion')) {
    clinicalUses = [
      'Recurrent dermatophytosis, tinea & mixed fungal skin lesions',
      'Inflammatory eczema flare & pruritus control',
      'High-margin retail repeat demand in humid seasons',
    ];
  } else {
    clinicalUses = [
      'Immunity, cellular recovery & general convalescence support',
      'Nutritional deficiency & chronic fatigue co-therapy',
      'High OTC & GP clinic acceptance with strong PTR margin',
    ];
  }

  let lifecycleTag: ProductLifecycleTag = product.lifecycleTag || 'Standard';
  if (!product.lifecycleTag) {
    if (
      txt.includes('monteluk') ||
      txt.includes('azith') ||
      txt.includes('cough') ||
      txt.includes('pedi') ||
      txt.includes('derm') ||
      txt.includes('cef')
    ) {
      lifecycleTag = 'Seasonal Peak';
    } else if (
      txt.includes('dapaglif') ||
      txt.includes('vildaglip') ||
      txt.includes('rosuva') ||
      txt.includes('nutra') ||
      txt.includes('nano')
    ) {
      lifecycleTag = 'New Launch';
    }
  }

  let peakSeasonMonths: string[] = [];
  if (product.peakSeasonMonths && product.peakSeasonMonths.length > 0) {
    peakSeasonMonths = product.peakSeasonMonths;
  } else if (txt.includes('derm') || txt.includes('gastro')) {
    peakSeasonMonths = ['Jul', 'Aug', 'Sep'];
  } else if (txt.includes('cef') || txt.includes('azith') || txt.includes('pedi') || txt.includes('monteluk') || txt.includes('cough')) {
    peakSeasonMonths = ['Oct', 'Nov', 'Dec', 'Jan', 'Feb'];
  } else if (lifecycleTag === 'Seasonal Peak') {
    peakSeasonMonths = ['Nov', 'Dec', 'Jan'];
  }

  return { clinicalUses, lifecycleTag, peakSeasonMonths };
}

function computeShelfLifePct(mfgDate: string, expiryDate: string, daysToExpiry: number): {
  totalShelfLifeDays: number;
  remainingShelfLifePct: number;
} {
  const mfgMs = new Date(`${mfgDate.slice(0, 10)}T00:00:00`).getTime();
  const expMs = new Date(`${expiryDate.slice(0, 10)}T00:00:00`).getTime();
  const rawTotal =
    !Number.isNaN(mfgMs) && !Number.isNaN(expMs) && expMs > mfgMs
      ? Math.round((expMs - mfgMs) / (1000 * 60 * 60 * 24))
      : 730;
  const totalShelfLifeDays = rawTotal >= 180 ? rawTotal : 730;
  const remainingShelfLifePct = Math.max(
    0,
    Math.min(100, Math.round((Math.max(0, daysToExpiry) / totalShelfLifeDays) * 100)),
  );
  return { totalShelfLifeDays, remainingShelfLifePct };
}

export function getPcdUnitEconomics(
  product: Product,
  avgMonthlyUnits = 0,
  overridesMap?: Record<string, PcdProductOverride>,
  now: Date = new Date(),
): PcdUnitEconomics {
  const allOverrides = overridesMap ?? loadPcdProductOverrides();
  const ov = allOverrides[product.id] || {};

  const seed = hashSeed(product.id || product.brandName || 'sku');
  const dosageForm = ov.dosageForm || inferDosageForm(product);
  const mrp = Math.max(0, Number(product.mrp) || 0);
  const gstPercentage =
    ov.gstPercentage !== undefined ? ov.gstPercentage : resolvePcdGstPercentage(product);

  // Determine Rate (Selling Rate) & Purchase Cost strictly from Product Sheet (never fabricated!)
  const explicitSelling = Math.max(0, Number(product.sellingRate) || 0);
  const legacyRate = Math.max(0, Number(product.purchaseRate) || 0);
  const rawRate = explicitSelling > 0 ? explicitSelling : legacyRate;

  // If explicit sellingRate is absent and legacy purchaseRate is very low vs MRP (<35%), treat legacy value as COGS only if no explicit cost exists
  const legacyLooksLikeCogs = explicitSelling <= 0 && mrp > 0 && legacyRate > 0 && legacyRate < mrp * 0.35;

  const defaultPtr =
    !legacyLooksLikeCogs && rawRate > 0
      ? Math.round(rawRate * 1.14 * 100) / 100
      : mrp > 0
        ? Math.round((mrp / (1 + gstPercentage / 100)) * 0.72 * 100) / 100
        : 0;
  const defaultPts = defaultPtr > 0 ? Math.round(defaultPtr * 0.9 * 100) / 100 : 0;
  const defaultNetPcd =
    !legacyLooksLikeCogs && rawRate > 0
      ? rawRate
      : defaultPts > 0
        ? Math.round(defaultPts * 0.92 * 100) / 100
        : 0;

  const ptr = ov.ptr !== undefined && ov.ptr > 0 ? ov.ptr : defaultPtr;
  const pts = ov.pts !== undefined && ov.pts > 0 ? ov.pts : defaultPts;
  const netPcdRate = ov.netPcdRate !== undefined && ov.netPcdRate > 0 ? ov.netPcdRate : defaultNetPcd;

  const defaultScheme =
    product.schemeText?.trim()
      ? product.schemeText.trim()
      : dosageForm === 'Nutraceuticals'
        ? '10+2'
        : dosageForm === 'Ointments'
          ? '5+1'
          : DEFAULT_SCHEMES[seed % DEFAULT_SCHEMES.length];
  const schemeLabel = ov.schemeLabel || defaultScheme;

  // Purchase Cost strictly from Product Sheet (DB purchase_cost or local override) — zero fake cogsRatio!
  const explicitCost = Math.max(0, Number(product.purchaseCost) || 0);
  const ovCost = ov.landingCost !== undefined && ov.landingCost > 0 ? ov.landingCost : 0;
  const landingCost =
    ovCost > 0
      ? ovCost
      : explicitCost > 0
        ? explicitCost
        : legacyLooksLikeCogs
          ? legacyRate
          : 0;

  const pricing = computePcdPricingBreakdown({
    mrp,
    ptr,
    pts,
    netPcdRate,
    landingCost,
    gstPercentage,
    schemeLabel,
  });

  // Deterministic Marg ERP Batch, Stock & FEFO Multi-Batch Inventory
  const dailyVelocity = avgMonthlyUnits > 0 ? Math.round((avgMonthlyUnits / 30) * 10) / 10 : 2 + (seed % 8);
  const isDemoLowStock = product.id === 'demo-p1' || product.id === 'demo-p4' || seed % 7 === 0;
  const isDemoNearExpiry = product.id === 'demo-p5' || product.id === 'demo-p7' || seed % 6 === 2;

  const defaultBoxes = isDemoLowStock
    ? Math.max(18, Math.round(dailyVelocity * (7 + (seed % 6))))
    : Math.max(120, Math.round(dailyVelocity * (28 + (seed % 40))));

  const availableBoxes =
    ov.stockBoxes !== undefined && ov.stockBoxes >= 0 ? Math.round(ov.stockBoxes) : defaultBoxes;

  let primaryExpiryDays = isDemoNearExpiry ? 115 + (seed % 50) : 290 + (seed % 260);
  let primaryExpiryDate = addDaysIso(now, primaryExpiryDays);
  if (ov.expiryDate) {
    const parsed = new Date(`${ov.expiryDate.slice(0, 10)}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      primaryExpiryDays = Math.ceil((parsed.getTime() - todayStart) / (1000 * 60 * 60 * 24));
      primaryExpiryDate = ov.expiryDate.slice(0, 10);
    }
  }

  const batchPrefix = (product.brandName || 'MDR').replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase() || 'MDR';
  const primaryBatchNo = ov.batchNo?.trim() || `${batchPrefix}-${2600 + (seed % 900)}`;

  // Distribute into up to 3 multi-batches sorted strictly FEFO (earliest expiry first)
  const rawBatches: Array<{ batchNo: string; mfgDate: string; expiryDate: string; daysToExpiry: number; boxesAvailable: number }> = [];
  if (availableBoxes <= 40) {
    rawBatches.push({
      batchNo: primaryBatchNo,
      mfgDate: addDaysIso(now, -(730 - primaryExpiryDays)),
      expiryDate: primaryExpiryDate,
      daysToExpiry: primaryExpiryDays,
      boxesAvailable: availableBoxes,
    });
  } else {
    const b1Boxes = Math.round(availableBoxes * 0.45);
    const b2Boxes = Math.round(availableBoxes * 0.35);
    const b3Boxes = Math.max(0, availableBoxes - b1Boxes - b2Boxes);

    rawBatches.push({
      batchNo: primaryBatchNo,
      mfgDate: addDaysIso(now, -(730 - primaryExpiryDays)),
      expiryDate: primaryExpiryDate,
      daysToExpiry: primaryExpiryDays,
      boxesAvailable: b1Boxes,
    });

    const b2Days = Math.max(primaryExpiryDays + 140, 410 + (seed % 150));
    rawBatches.push({
      batchNo: `${batchPrefix}-${2600 + ((seed + 37) % 900)}`,
      mfgDate: addDaysIso(now, -(730 - b2Days)),
      expiryDate: addDaysIso(now, b2Days),
      daysToExpiry: b2Days,
      boxesAvailable: b2Boxes,
    });

    if (b3Boxes > 0) {
      const b3Days = Math.max(b2Days + 160, 590 + (seed % 120));
      rawBatches.push({
        batchNo: `${batchPrefix}-${2600 + ((seed + 83) % 900)}`,
        mfgDate: addDaysIso(now, -(730 - b3Days)),
        expiryDate: addDaysIso(now, b3Days),
        daysToExpiry: b3Days,
        boxesAvailable: b3Boxes,
      });
    }
  }

  const batches: ProductBatchInfo[] = rawBatches
    .map((b) => {
      const life = computeShelfLifePct(b.mfgDate, b.expiryDate, b.daysToExpiry);
      return {
        ...b,
        totalShelfLifeDays: life.totalShelfLifeDays,
        remainingShelfLifePct: life.remainingShelfLifePct,
      };
    })
    .sort((a, b) => a.daysToExpiry - b.daysToExpiry);

  const daysOfCover = dailyVelocity > 0 ? Math.max(1, Math.round(availableBoxes / dailyVelocity)) : 90;
  const nearestExpiryDays = Math.min(...batches.map(b => b.daysToExpiry));
  const isNearExpiry = nearestExpiryDays < 180;
  const isLowStock = daysOfCover < 15;
  const stockStatus: StockExpiryStatus = isLowStock
    ? 'Low Stock'
    : isNearExpiry
      ? 'Near-Expiry Push'
      : 'In Stock';

  // 90-Day Procurement Reorder Engine
  const vendorName =
    ov.vendorName?.trim() ||
    product.vendorName?.trim() ||
    product.manufacturer?.trim() ||
    DEFAULT_VENDORS[seed % DEFAULT_VENDORS.length];
  const batchMoq = Math.max(
    50,
    Math.round(ov.batchMoq ?? product.batchMoq ?? (dosageForm === 'Injectables' ? 100 : 250)),
  );
  const leadTimeDays = Math.max(
    7,
    Math.round(ov.leadTimeDays ?? product.leadTimeDays ?? (20 + (seed % 20))),
  );
  const safetyStockDays = Math.max(
    5,
    Math.round(ov.safetyStockDays ?? product.safetyStockDays ?? 15),
  );
  const safetyStockBoxes = Math.max(10, Math.round(dailyVelocity * safetyStockDays));
  const reorderPointBoxes = Math.round(dailyVelocity * leadTimeDays + safetyStockBoxes);
  const needsReorderIndent = availableBoxes <= Math.round(reorderPointBoxes * 1.1);
  const ninetyDayDemandGap = Math.max(batchMoq, Math.round(dailyVelocity * 90 - availableBoxes));
  const indent90DayQty = Math.ceil(ninetyDayDemandGap / batchMoq) * batchMoq;
  const artworkStatus: PackagingArtworkStatus =
    ov.artworkStatus || product.artworkStatus || ARTWORK_CYCLE[seed % ARTWORK_CYCLE.length];

  const lifecycleData = inferClinicalUsesAndLifecycle(product);
  const clinicalUses =
    ov.clinicalUses && ov.clinicalUses.length > 0 ? ov.clinicalUses : lifecycleData.clinicalUses;
  const lifecycleTag = ov.lifecycleTag || lifecycleData.lifecycleTag;
  const peakSeasonMonths =
    ov.peakSeasonMonths && ov.peakSeasonMonths.length > 0
      ? ov.peakSeasonMonths
      : lifecycleData.peakSeasonMonths;

  return {
    dosageForm,
    ...pricing,
    availableBoxes,
    dailyVelocity,
    daysOfCover,
    nearestExpiryDays,
    isNearExpiry,
    isLowStock,
    stockStatus,
    batches,
    vendorName,
    batchMoq,
    leadTimeDays,
    safetyStockDays,
    safetyStockBoxes,
    reorderPointBoxes,
    needsReorderIndent,
    indent90DayQty,
    artworkStatus,
    clinicalUses,
    lifecycleTag,
    peakSeasonMonths,
  };
}

/**
 * Finds the best complementary Therapeutic Combo pairing SKU from the catalog
 * (e.g., Antibiotic -> Gastro PPI, Cardio-Diabetic -> Multivitamin/Neuro, Ortho -> Gastro/Calcium).
 */
export function getTherapeuticComboPairing(
  primary: Product,
  allProducts: Product[],
): { pairedProduct: Product; rationale: string } | null {
  const candidates = allProducts.filter((p) => p.id !== primary.id && p.status !== 'Inactive');
  if (candidates.length === 0) return null;

  const pText = `${primary.brandName} ${primary.composition} ${primary.segment || ''}`.toLowerCase();

  const findMatch = (keywords: string[]) =>
    candidates.find((c) => {
      const txt = `${c.brandName} ${c.composition} ${c.segment || ''}`.toLowerCase();
      return keywords.some((kw) => txt.includes(kw));
    });

  if (pText.includes('cef') || pText.includes('antibio') || pText.includes('azith') || pText.includes('amox')) {
    const gastro = findMatch(['panmad', 'pantoprazole', 'rabeprazole', 'dsr', 'gastro', 'omeprazole']);
    if (gastro) {
      return {
        pairedProduct: gastro,
        rationale: 'Classic Rx Co-Prescription: Antibiotic + PPI/Gastro protective combo',
      };
    }
  }

  if (pText.includes('pan') || pText.includes('gastro') || pText.includes('rab')) {
    const abx = findMatch(['madro-cef', 'cefixime', 'antibio', 'amox', 'ortho', 'diclo', 'aceclo']);
    if (abx) {
      return {
        pairedProduct: abx,
        rationale: 'High-Attach Rx Bundle: Gastro-protection paired with Antibiotic / Analgesic line',
      };
    }
  }

  if (pText.includes('ortho') || pText.includes('pain') || pText.includes('aceclo') || pText.includes('neuro')) {
    const companion = findMatch(['calcium', 'd3', 'methylcobalamin', 'pregabalin', 'pan', 'gastro']);
    if (companion) {
      return {
        pairedProduct: companion,
        rationale: 'Ortho-Neuro Prescription Basket: Co-dispensed supplement / PPI companion',
      };
    }
  }

  if (pText.includes('cardio') || pText.includes('diab') || pText.includes('telmi') || pText.includes('metform')) {
    const companion = findMatch(['rosuva', 'atorva', 'nutra', 'multivitamin', 'cardio', 'diab']);
    if (companion) {
      return {
        pairedProduct: companion,
        rationale: 'Chronic Therapy Refill Combo: High repeat compliance & monthly box velocity',
      };
    }
  }

  // Fallback: different therapeutic segment top candidate
  const crossSeg = candidates.find(
    (c) => (c.segment || '').toLowerCase() !== (primary.segment || '').toLowerCase(),
  );
  const chosen = crossSeg || candidates[0];
  return {
    pairedProduct: chosen,
    rationale: `Cross-Division Basket: Pair ${primary.segment || 'Primary'} with ${chosen.segment || 'Complement'} SKU`,
  };
}
