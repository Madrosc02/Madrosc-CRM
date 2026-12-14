import type { Product } from '../types';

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
  daysOfCover: number;
  nearestExpiryDays: number;
  isNearExpiry: boolean;
  isLowStock: boolean;
  stockStatus: StockExpiryStatus;
  batches: ProductBatchInfo[];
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

const DEFAULT_SCHEMES = ['10+1', '10+2', '10+1', 'Net Rate', '5+1', '10+2', '10+1', '10+2'] as const;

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
  const mrp = Math.max(1, Number(product.mrp) || 120);
  const gstPercentage =
    ov.gstPercentage !== undefined ? ov.gstPercentage : resolvePcdGstPercentage(product);

  // Determine PTR, PTS, Net PCD Rate, and Landing Cost (COGS)
  const rawRate = Number(product.purchaseRate) || 0;
  // In Madrosc CRM, purchaseRate on demo/live records is typically the billing/PCD rate (~45%-65% of MRP),
  // whereas if someone entered true factory COGS (<35% of MRP), infer billing PTR/Net PCD cleanly.
  const rateLooksLikeCogs = rawRate > 0 && rawRate < mrp * 0.35;

  const defaultPtr =
    !rateLooksLikeCogs && rawRate > 0
      ? Math.round(rawRate * 1.14 * 100) / 100
      : Math.round((mrp / (1 + gstPercentage / 100)) * 0.72 * 100) / 100;
  const defaultPts = Math.round(defaultPtr * 0.9 * 100) / 100;
  const defaultNetPcd =
    !rateLooksLikeCogs && rawRate > 0 ? rawRate : Math.round(defaultPts * 0.92 * 100) / 100;

  const ptr = ov.ptr !== undefined && ov.ptr > 0 ? ov.ptr : defaultPtr;
  const pts = ov.pts !== undefined && ov.pts > 0 ? ov.pts : defaultPts;
  const netPcdRate = ov.netPcdRate !== undefined && ov.netPcdRate > 0 ? ov.netPcdRate : defaultNetPcd;

  const defaultScheme =
    dosageForm === 'Nutraceuticals'
      ? '10+2'
      : dosageForm === 'Ointments'
        ? '5+1'
        : DEFAULT_SCHEMES[seed % DEFAULT_SCHEMES.length];
  const schemeLabel = ov.schemeLabel || defaultScheme;
  const dilution = parseSchemeDilutionPct(schemeLabel);
  const estNetRealization = netPcdRate * (1 - dilution / 100);

  // Realistic PCD Landing Cost (leaves 28%–52% Net Margin)
  const cogsRatio = 0.5 + (seed % 18) * 0.01; // 0.50 .. 0.67 of effective realization -> 33%..50% net margin
  const defaultLandingCost = rateLooksLikeCogs
    ? rawRate
    : Math.round(estNetRealization * cogsRatio * 100) / 100;
  const landingCost =
    ov.landingCost !== undefined && ov.landingCost > 0 ? ov.landingCost : defaultLandingCost;

  const pricing = computePcdPricingBreakdown({
    mrp,
    ptr,
    pts,
    netPcdRate,
    landingCost,
    gstPercentage,
    schemeLabel,
  });

  // Deterministic Marg ERP Batch, Stock & Expiry (overrideable via Add/Edit drawer)
  const dailyVelocity = avgMonthlyUnits > 0 ? avgMonthlyUnits / 30 : 2 + (seed % 8);
  const isDemoLowStock = product.id === 'demo-p1' || product.id === 'demo-p4' || seed % 7 === 0;
  const isDemoNearExpiry = product.id === 'demo-p5' || product.id === 'demo-p7' || seed % 6 === 2;

  const defaultBoxes = isDemoLowStock
    ? Math.max(18, Math.round(dailyVelocity * (7 + (seed % 6)))) // 7-12 days cover (<15d)
    : Math.max(120, Math.round(dailyVelocity * (28 + (seed % 40))));

  const availableBoxes =
    ov.stockBoxes !== undefined && ov.stockBoxes >= 0 ? Math.round(ov.stockBoxes) : defaultBoxes;

  let primaryExpiryDays = isDemoNearExpiry ? 115 + (seed % 50) : 320 + (seed % 360);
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

  const primaryBoxes = availableBoxes > 40 ? Math.round(availableBoxes * 0.65) : availableBoxes;
  const reserveBoxes = Math.max(0, availableBoxes - primaryBoxes);

  const batches: ProductBatchInfo[] = [
    {
      batchNo: primaryBatchNo,
      mfgDate: addDaysIso(now, -(180 + (seed % 90))),
      expiryDate: primaryExpiryDate,
      daysToExpiry: primaryExpiryDays,
      boxesAvailable: primaryBoxes,
    },
  ];
  if (reserveBoxes > 0) {
    const reserveExpiryDays = Math.max(primaryExpiryDays + 180, 420 + (seed % 180));
    batches.push({
      batchNo: `${batchPrefix}-${2600 + ((seed + 37) % 900)}`,
      mfgDate: addDaysIso(now, -(45 + (seed % 45))),
      expiryDate: addDaysIso(now, reserveExpiryDays),
      daysToExpiry: reserveExpiryDays,
      boxesAvailable: reserveBoxes,
    });
  }

  const daysOfCover = dailyVelocity > 0 ? Math.max(1, Math.round(availableBoxes / dailyVelocity)) : 90;
  const nearestExpiryDays = Math.min(...batches.map(b => b.daysToExpiry));
  const isNearExpiry = nearestExpiryDays < 180;
  const isLowStock = daysOfCover < 15;
  const stockStatus: StockExpiryStatus = isLowStock
    ? 'Low Stock'
    : isNearExpiry
      ? 'Near-Expiry Push'
      : 'In Stock';

  return {
    dosageForm,
    ...pricing,
    availableBoxes,
    daysOfCover,
    nearestExpiryDays,
    isNearExpiry,
    isLowStock,
    stockStatus,
    batches,
  };
}
