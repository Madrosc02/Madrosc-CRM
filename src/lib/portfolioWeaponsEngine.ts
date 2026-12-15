import type { Customer, Invoice, Product, SpecialMoleculeDemand } from '../types';
import { getPcdUnitEconomics, loadPcdProductOverrides, parseSchemeDilutionPct } from './pcdUnitEconomics';
import { extractPartnerMeta } from './partnerMetadata';

const DAY_MS = 1000 * 60 * 60 * 24;

// --- 1. 90-DAY SLOW/NON-MOVING AUTO-SCHEME ADVISOR (STRICT 18% NET MARGIN FLOOR) ---

export interface AutoSchemeRecommendation {
  product: Product;
  status: 'Non-Moving' | 'Slow-Moving';
  qty90d: number;
  priorQty90d: number;
  dropPct: number | null;
  currentScheme: string;
  recommendedScheme: string;
  currentNetMarginPct: number;
  projectedNetMarginPct: number;
  projectedEffectiveNetRate: number;
  availableBoxes: number;
  rationale: string;
}

const CLEARANCE_CANDIDATES = ['5+1', '10+2', '10+1', 'Net Rate'] as const;

export function compute90DaySchemeAdvisor(params: {
  products: Product[];
  invoices: Invoice[];
  now?: Date;
}): AutoSchemeRecommendation[] {
  const { products, invoices, now = new Date() } = params;
  const overrides = loadPcdProductOverrides();
  const nowMs = now.getTime();
  const d90Start = nowMs - 90 * DAY_MS;
  const d180Start = nowMs - 180 * DAY_MS;

  const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const qty90Map = new Map<string, number>();
  const priorQty90Map = new Map<string, number>();

  for (const inv of invoices) {
    const invMs = new Date(inv.date).getTime();
    if (Number.isNaN(invMs)) continue;
    for (const item of inv.items || []) {
      const itemNorm = norm(item.productName);
      if (!itemNorm) continue;
      const matched = products.find(
        (p) =>
          norm(p.brandName) === itemNorm ||
          (norm(p.brandName) && (itemNorm.includes(norm(p.brandName)) || norm(p.brandName).includes(itemNorm))),
      );
      if (!matched) continue;
      const qty = Math.max(0, Number(item.quantity) || 0);
      if (invMs >= d90Start && invMs <= nowMs) {
        qty90Map.set(matched.id, (qty90Map.get(matched.id) || 0) + qty);
      } else if (invMs >= d180Start && invMs < d90Start) {
        priorQty90Map.set(matched.id, (priorQty90Map.get(matched.id) || 0) + qty);
      }
    }
  }

  const recommendations: AutoSchemeRecommendation[] = [];

  for (const p of products) {
    if (p.status === 'Inactive') continue;
    const qty90d = qty90Map.get(p.id) || 0;
    const priorQty90d = priorQty90Map.get(p.id) || 0;
    const dropPct =
      priorQty90d > 0 ? Math.round(((qty90d - priorQty90d) / priorQty90d) * 1000) / 10 : null;

    const isNonMoving = qty90d === 0;
    const isSlowMoving =
      !isNonMoving && ((dropPct !== null && dropPct < -30) || qty90d / 3 < 15);

    if (!isNonMoving && !isSlowMoving) continue;

    const econ = getPcdUnitEconomics(p, qty90d / 3, overrides, now);
    const currentScheme = econ.schemeLabel;
    const landing = econ.landingCost;
    const netRate = econ.netPcdRate;

    // Pick strongest clearance scheme respecting strict >= 18.0% Net Margin floor above Landing Cost
    let chosenScheme: string = 'Net Rate';
    let chosenMarginPct = econ.netMarginPercent;
    let chosenEffRate = econ.effectiveNetRealization;

    for (const cand of CLEARANCE_CANDIDATES) {
      const dil = parseSchemeDilutionPct(cand);
      const eff = Math.round(netRate * (1 - dil / 100) * 100) / 100;
      const margin = eff > 0 ? Math.round(((eff - landing) / eff) * 1000) / 10 : 0;
      if (margin >= 18.0) {
        chosenScheme = cand;
        chosenMarginPct = margin;
        chosenEffRate = eff;
        break;
      }
    }

    // If current scheme is already equal or better clearance and valid, try escalating or skip if already applied
    if (chosenScheme === currentScheme) continue;

    recommendations.push({
      product: p,
      status: isNonMoving ? 'Non-Moving' : 'Slow-Moving',
      qty90d,
      priorQty90d,
      dropPct,
      currentScheme,
      recommendedScheme: chosenScheme,
      currentNetMarginPct: econ.netMarginPercent,
      projectedNetMarginPct: chosenMarginPct,
      projectedEffectiveNetRate: chosenEffRate,
      availableBoxes: econ.availableBoxes,
      rationale: isNonMoving
        ? `0 boxes billed in 90 days (${econ.availableBoxes} in stock). Activate ${chosenScheme} clearance while protecting ${chosenMarginPct.toFixed(1)}% margin (≥18% floor).`
        : dropPct !== null && dropPct < -30
          ? `90-day velocity dropped ${Math.abs(dropPct).toFixed(1)}% vs prior 90d. Push ${chosenScheme} to recapture dispatches.`
          : `Low 90-day run-rate (${qty90d} boxes). Offer ${chosenScheme} to lift partner trial velocity.`,
    });
  }

  return recommendations.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'Non-Moving' ? -1 : 1;
    return b.availableBoxes - a.availableBoxes;
  });
}

// --- 2. INSTANT BRAND / INITIALS / SALT OMNI-SEARCH ---

export const OMNI_SEGMENT_CHIPS = [
  'All',
  'Cardio',
  'Diabetic',
  'Antibiotics',
  'Gastro',
  'Ortho',
  'Derma',
  'Pediatric',
] as const;

export type OmniSegmentChip = (typeof OMNI_SEGMENT_CHIPS)[number];

export function matchesOmniSegmentChip(product: Product, chip: OmniSegmentChip): boolean {
  if (chip === 'All') return true;
  const txt = `${product.segment || ''} ${product.composition || ''} ${product.brandName || ''}`.toLowerCase();
  switch (chip) {
    case 'Cardio':
      return txt.includes('cardio') || txt.includes('telmi') || txt.includes('rosuva') || txt.includes('atorva') || txt.includes('amlod');
    case 'Diabetic':
      return txt.includes('diab') || txt.includes('metform') || txt.includes('glime') || txt.includes('dapaglif') || txt.includes('sitaglip');
    case 'Antibiotics':
      return txt.includes('antibio') || txt.includes('cef') || txt.includes('azith') || txt.includes('amox') || txt.includes('clav');
    case 'Gastro':
      return txt.includes('gastro') || txt.includes('panto') || txt.includes('rab') || txt.includes('dsr') || txt.includes('panmad');
    case 'Ortho':
      return txt.includes('ortho') || txt.includes('aceclo') || txt.includes('diclo') || txt.includes('neuro') || txt.includes('calc');
    case 'Derma':
      return txt.includes('derm') || txt.includes('ketoc') || txt.includes('itra') || txt.includes('cream');
    case 'Pediatric':
      return txt.includes('pedi') || txt.includes('syp') || txt.includes('drop') || txt.includes('monteluk');
    default:
      return true;
  }
}

function getBrandInitials(brandName: string): string {
  return (brandName || '')
    .split(/[\s\-_]+/)
    .filter(Boolean)
    .map((part) => part[0]?.toLowerCase() || '')
    .join('');
}

export function filterProductsOmniSearch(
  products: Product[],
  query: string,
  segmentChip: OmniSegmentChip,
): Product[] {
  const q = query.trim().toLowerCase();
  return products
    .filter((p) => {
      if (p.status === 'Inactive') return false;
      if (!matchesOmniSegmentChip(p, segmentChip)) return false;
      if (!q) return true;

      const brand = (p.brandName || '').toLowerCase();
      const comp = (p.composition || '').toLowerCase();
      const seg = (p.segment || '').toLowerCase();
      const initials = getBrandInitials(p.brandName || '');
      const compactBrand = brand.replace(/[^a-z0-9]/g, '');

      return (
        brand.includes(q) ||
        comp.includes(q) ||
        seg.includes(q) ||
        initials.startsWith(q) ||
        compactBrand.startsWith(q)
      );
    })
    .slice(0, 20);
}

// --- 3. SEGMENT-AWARE CROSS-SELL & CONFIDENTIAL PER-CLIENT TRIAL SCHEME ENGINE ---

export interface CrossSellPitchRecommendation {
  product: Product;
  segment: string;
  priorityReason: string;
  isSameSegmentSister: boolean;
  isSeasonalOrNewLaunch: boolean;
  clinicalUses: string[];
  ptr: number;
  netRate: number;
  standardScheme: string;
  confidentialTrialScheme: string;
  trialPitchScript: string;
  trialNetMarginPct: number;
}

export function computePartnerCrossSellRecommendations(params: {
  customer: Customer;
  customerInvoices: Invoice[];
  products: Product[];
}): CrossSellPitchRecommendation[] {
  const { customer, customerInvoices, products } = params;
  const overrides = loadPcdProductOverrides();
  const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const boughtProductIds = new Set<string>();
  const boughtSegments = new Set<string>();

  for (const inv of customerInvoices) {
    for (const item of inv.items || []) {
      const itemNorm = norm(item.productName);
      const matched = products.find(
        (p) =>
          norm(p.brandName) === itemNorm ||
          (norm(p.brandName) && (itemNorm.includes(norm(p.brandName)) || norm(p.brandName).includes(itemNorm))),
      );
      if (matched) {
        boughtProductIds.add(matched.id);
        if (matched.segment) boughtSegments.add(matched.segment.toLowerCase());
      }
    }
  }

  const meta = extractPartnerMeta(customer);
  for (const div of meta.coveredDivisions) {
    const dLower = div.toLowerCase();
    boughtSegments.add(dLower);
    if (dLower.includes('cardio') || dLower.includes('diab')) {
      boughtSegments.add('cardio-diabetic');
      boughtSegments.add('cardiology');
      boughtSegments.add('diabetology');
    }
  }

  const unbilled = products.filter((p) => p.status !== 'Inactive' && !boughtProductIds.has(p.id));

  const scored = unbilled.map((p) => {
    const econ = getPcdUnitEconomics(p, 0, overrides);
    const seg = p.segment || 'General';
    const segLower = seg.toLowerCase();
    const isSameSegmentSister =
      boughtSegments.has(segLower) ||
      Array.from(boughtSegments).some(
        (bs) =>
          (bs.includes('cardio') || bs.includes('diab')) &&
          (segLower.includes('cardio') || segLower.includes('diab')),
      ) ||
      Array.from(boughtSegments).some((bs) => segLower.includes(bs) || bs.includes(segLower));

    const isSeasonalOrNewLaunch =
      econ.lifecycleTag === 'Seasonal Peak' || econ.lifecycleTag === 'New Launch';

    let score = 10;
    let priorityReason = 'Portfolio White-Space Expansion';
    if (isSameSegmentSister) {
      score += 50;
      priorityReason = `Unbilled ${seg} Sister SKU (Active Buyer Segment)`;
    }
    if (isSeasonalOrNewLaunch) {
      score += 25;
      if (!isSameSegmentSister) {
        priorityReason = `${econ.lifecycleTag} Focus (${econ.peakSeasonMonths.slice(0, 3).join('/') || 'Fresh Allocation'})`;
      }
    }

    // Generate Confidential Per-Client Trial Scheme (respecting >=18% margin floor)
    const trialCandidates: Array<{ label: string; tag: string }> = [
      { label: '5+1', tag: '5+1 Opening Trial Slab (Confidential)' },
      { label: '10+2', tag: '10+2 Introductory Trial Offer (Confidential)' },
      { label: '10+1', tag: '10+1 Trial Starter Slab (Confidential)' },
    ];
    let confidentialTrialScheme = '10+1 Intro Trial Offer';
    let trialNetMarginPct = econ.netMarginPercent;
    for (const tc of trialCandidates) {
      const dil = parseSchemeDilutionPct(tc.label);
      const eff = econ.netPcdRate * (1 - dil / 100);
      const margin = eff > 0 ? Math.round(((eff - econ.landingCost) / eff) * 1000) / 10 : 0;
      if (margin >= 18) {
        confidentialTrialScheme = tc.tag;
        trialNetMarginPct = margin;
        break;
      }
    }

    return {
      score,
      rec: {
        product: p,
        segment: seg,
        priorityReason,
        isSameSegmentSister,
        isSeasonalOrNewLaunch,
        clinicalUses: econ.clinicalUses,
        ptr: econ.ptr,
        netRate: econ.netPcdRate,
        standardScheme: econ.schemeLabel,
        confidentialTrialScheme,
        trialPitchScript: `For ${customer.firmName} only: trial ${p.brandName} (${p.composition}) under private ${confidentialTrialScheme.replace(' (Confidential)', '')} — ${econ.clinicalUses[0] || ''}.`,
        trialNetMarginPct,
      },
    };
  });

  scored.sort((a, b) => b.score - a.score || b.rec.trialNetMarginPct - a.rec.trialNetMarginPct);
  return scored.slice(0, 6).map((s) => s.rec);
}

// --- 4. SPECIAL MOLECULE DEMAND STORE & AUTO-RANKING ENGINE ---

const SPECIAL_DEMAND_STORAGE_KEY = 'madrosc_special_molecule_demands_v1';

export function getDemoSpecialDemands(customers: Customer[]): SpecialMoleculeDemand[] {
  const pickCust = (idx: number) => customers[idx % Math.max(1, customers.length)]?.id || `demo-c${idx + 1}`;
  const daysAgo = (d: number) => new Date(Date.now() - d * DAY_MS).toISOString();
  return [
    {
      id: 'smd-1',
      partnerId: pickCust(0),
      executiveName: 'Rajesh K.',
      saltComposition: 'Telmisartan + Chlorthalidone',
      strength: '40mg + 12.5mg',
      dosageForm: 'Tablets',
      packingType: '10x10 Alu-Alu',
      estMonthlyBoxes: 240,
      remark: 'High cardiologist Rx demand across Mumbai suburban belt.',
      launchStatus: 'Approved for Launch',
      createdAt: daysAgo(12),
    },
    {
      id: 'smd-2',
      partnerId: pickCust(1),
      executiveName: 'Sneha M.',
      saltComposition: 'Telmisartan + Chlorthalidone',
      strength: '40mg + 12.5mg',
      dosageForm: 'Tablets',
      packingType: '10x10 Alu-Alu',
      estMonthlyBoxes: 180,
      remark: 'Requested alongside Telmisartan plain monopoly.',
      launchStatus: 'Approved for Launch',
      createdAt: daysAgo(8),
    },
    {
      id: 'smd-3',
      partnerId: pickCust(2),
      executiveName: 'Arjun V.',
      saltComposition: 'Telmisartan + Chlorthalidone',
      strength: '40mg + 12.5mg',
      dosageForm: 'Tablets',
      packingType: '10x10 Alu-Alu',
      estMonthlyBoxes: 150,
      remark: 'Partner needs competitive 10+1 rate card before Q1.',
      launchStatus: 'Vendor Sourcing',
      createdAt: daysAgo(4),
    },
    {
      id: 'smd-4',
      partnerId: pickCust(3),
      executiveName: 'Sneha M.',
      saltComposition: 'Dapagliflozin + Sitagliptin + Metformin ER',
      strength: '10mg + 100mg + 500mg',
      dosageForm: 'Tablets',
      packingType: '10x10 Alu-Alu',
      estMonthlyBoxes: 320,
      remark: 'Diabetology triple FDC gaining share quickly.',
      launchStatus: 'Vendor Sourcing',
      createdAt: daysAgo(5),
    },
    {
      id: 'smd-5',
      partnerId: pickCust(4),
      executiveName: 'Rajesh K.',
      saltComposition: 'Cefpodoxime Proxetil + Potassium Clavulanate',
      strength: '200mg + 125mg',
      dosageForm: 'Tablets',
      packingType: '10x6 Alu-Alu',
      estMonthlyBoxes: 210,
      remark: 'Winter ENT / chest physician urgent ask.',
      launchStatus: 'Logged',
      createdAt: daysAgo(2),
    },
  ];
}

export function loadLocalSpecialDemands(): SpecialMoleculeDemand[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SPECIAL_DEMAND_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalSpecialDemands(list: SpecialMoleculeDemand[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPECIAL_DEMAND_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export interface RankedMoleculeCandidate {
  key: string;
  saltComposition: string;
  strength: string;
  dosageForm: string;
  packingType: string;
  requestingPartnersCount: number;
  totalEstMonthlyBoxes: number;
  isHighPriorityLaunchCandidate: boolean;
  latestStatus: SpecialMoleculeDemand['launchStatus'];
  demands: SpecialMoleculeDemand[];
}

export function aggregateRankedSpecialDemands(
  demands: SpecialMoleculeDemand[],
): RankedMoleculeCandidate[] {
  const groups = new Map<string, SpecialMoleculeDemand[]>();

  for (const d of demands) {
    const key = `${d.saltComposition.trim().toLowerCase()}::${d.strength.trim().toLowerCase()}`;
    const arr = groups.get(key) || [];
    arr.push(d);
    groups.set(key, arr);
  }

  const ranked: RankedMoleculeCandidate[] = [];
  for (const [key, list] of groups.entries()) {
    const uniquePartners = new Set(list.map((d) => d.partnerId));
    const totalEstMonthlyBoxes = list.reduce((s, d) => s + (Number(d.estMonthlyBoxes) || 0), 0);
    const requestingPartnersCount = uniquePartners.size;
    const isHighPriorityLaunchCandidate =
      requestingPartnersCount >= 3 || totalEstMonthlyBoxes >= 500;

    const latest = [...list].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )[0];

    ranked.push({
      key,
      saltComposition: latest.saltComposition,
      strength: latest.strength,
      dosageForm: latest.dosageForm,
      packingType: latest.packingType,
      requestingPartnersCount,
      totalEstMonthlyBoxes,
      isHighPriorityLaunchCandidate,
      latestStatus: latest.launchStatus,
      demands: list,
    });
  }

  ranked.sort(
    (a, b) =>
      Number(b.isHighPriorityLaunchCandidate) - Number(a.isHighPriorityLaunchCandidate) ||
      b.requestingPartnersCount - a.requestingPartnersCount ||
      b.totalEstMonthlyBoxes - a.totalEstMonthlyBoxes,
  );
  return ranked;
}
