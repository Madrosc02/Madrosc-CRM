import type { Invoice, LeadProforma, PitchCatalogProduct, ProformaItem, ProformaWorkspace } from '../types';
import type { EnterpriseSettings } from './workspace';
import { formatINR } from './currencyFormat';
import { computeDefaultFreeQty, numberToIndianWords } from './leadsEngine';
import { sanitizePharmaText } from './textSanitizer';

export type ProformaWorkspaceMode = ProformaWorkspace;

export function resolveProformaWorkspace(
  p: Pick<LeadProforma, 'workspace' | 'entityContext' | 'customerId' | 'leadId' | 'proformaNumber'>,
): ProformaWorkspaceMode {
  if (p.workspace === 'acquisition' || p.workspace === 'partner_crm') {
    return p.workspace;
  }
  if (p.customerId) return 'partner_crm';
  if (p.leadId) return 'acquisition';
  if (String(p.proformaNumber || '').trim().toUpperCase().startsWith('LPI-')) {
    return 'acquisition';
  }
  if (p.entityContext === 'LEAD') return 'acquisition';
  return 'partner_crm';
}

export function filterProformasByWorkspace(
  proformas: LeadProforma[],
  workspaceMode: ProformaWorkspaceMode,
): LeadProforma[] {
  return (proformas || []).filter(
    (p) => !p.deletedAt && resolveProformaWorkspace(p) === workspaceMode,
  );
}

export type RateMemorySource = 'last_invoice' | 'last_proforma' | 'rate_list' | 'unset';

export type RowGuardrailStatus = 'loss' | 'low_margin' | 'ok' | 'no_cost_data';

export interface ProductCostSignal {
  productId: string;
  brandName: string;
  hasCostData: boolean;
  costIncreased: boolean;
  costDecreased: boolean;
  costUpdatedAt: string | null;
  /** Strictly null for every non-Super-Admin user */
  currentCost: number | null;
  /** Strictly null for every non-Super-Admin user */
  previousCost: number | null;
  /** Strictly null for every non-Super-Admin user */
  costChangePct: number | null;
  /** Strictly null for every non-Super-Admin user */
  costSource: string | null;
}

export interface ServerGuardrailResult {
  rowId: string;
  productId: string;
  status: RowGuardrailStatus;
  hasCostData: boolean;
  costIncreased: boolean;
  costUpdatedAt: string | null;
  currentCost: number | null;
  previousCost: number | null;
  costChangePct: number | null;
  marginPct: number | null;
}

export interface ClientPreviousRateEntry {
  rate: number;
  discountPct: number;
  freeQty: number;
  qty: number;
  date: string;
  refNo: string;
  source: 'invoice' | 'proforma';
}

export interface PartnerProformaRow extends ProformaItem {
  rowId: string;
  /** Blank default — MUST stay null until user explicitly types a quantity */
  qtyInput: number | null;
  rateSource: RateMemorySource;
  rateSourceDate?: string;
  rateSourceRef?: string;
  rateListPrice: number;
  stockQty?: number | null;
  stockStatus?: 'In Stock' | 'Low Stock' | 'Out of Stock';
}

export interface GstSlabSummary {
  gstPct: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
}

export interface PartnerProformaTotals {
  lineCount: number;
  billedLineCount: number;
  totalQty: number;
  totalFreeQty: number;
  subtotalAmount: number;
  discountTotal: number;
  cashDiscountAmount: number;
  freeGoodsValue: number;
  taxableAmount: number;
  freightAmount: number;
  freightGstPct: number;
  freightGstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTaxAmount: number;
  roundOff: number;
  grandTotal: number;
  gstSlabs: GstSlabSummary[];
}

export interface RowGuardrailEvaluation {
  status: RowGuardrailStatus;
  hasCostData: boolean;
  costIncreased: boolean;
  costDecreased: boolean;
  costUpdatedAt: string | null;
  effectiveRate: number;
  /** Strictly masked to null for non-Super-Admin */
  currentCost: number | null;
  /** Strictly masked to null for non-Super-Admin */
  previousCost: number | null;
  /** Strictly masked to null for non-Super-Admin */
  costChangePct: number | null;
  /** Strictly masked to null for non-Super-Admin */
  marginPct: number | null;
  /** Strictly masked to null for non-Super-Admin */
  marginWithFreePct: number | null;
  badgeText: string | null;
}

export const LOW_MARGIN_THRESHOLD_PCT = 25;

const STATE_GST_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

export function normProductKey(val?: string | null): string {
  return String(val ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function getStateNameFromGstCode(code?: string | null): string {
  const c = String(code ?? '').trim().slice(0, 2);
  return STATE_GST_CODES[c] || '';
}

export function resolveStateKey(stateText?: string | null, gstin?: string | null): string {
  const gstCode = String(gstin ?? '').trim().slice(0, 2);
  if (gstCode && STATE_GST_CODES[gstCode]) {
    return STATE_GST_CODES[gstCode].toLowerCase().replace(/[^a-z]/g, '');
  }
  const s = String(stateText ?? '').toLowerCase().trim();
  if (!s) return '';
  if (s.includes('chandigarh')) return 'chandigarh';
  if (s.includes('panchkula') || s.includes('ambala') || s.includes('haryana')) return 'haryana';
  if (s.includes('mohali') || s.includes('ludhiana') || s.includes('amritsar') || s.includes('punjab')) return 'punjab';
  if (s.includes('delhi')) return 'delhi';
  return s.replace(/[^a-z]/g, '');
}

export function detectTaxTypeForSupply(
  company: Pick<EnterpriseSettings['company'], 'gstin' | 'officeAddress'>,
  buyerState?: string | null,
  buyerGstin?: string | null,
): 'CGST_SGST' | 'IGST' {
  const sellerKey = resolveStateKey(company.officeAddress, company.gstin) || 'chandigarh';
  const buyerKey = resolveStateKey(buyerState, buyerGstin);
  if (!buyerKey) return 'IGST';
  return sellerKey === buyerKey ? 'CGST_SGST' : 'IGST';
}

/**
 * Builds rate memory strictly from prior Acquisition LPIs quoted to the SAME leadId.
 * NEVER touches Partner CRM invoices or partner proformas.
 */
export function buildLeadRateMemoryMap(
  leadId: string,
  acquisitionProformas: LeadProforma[],
): Map<string, ClientPreviousRateEntry> {
  const map = new Map<string, ClientPreviousRateEntry>();
  if (!leadId) return map;

  const sameLeadProformas = (acquisitionProformas || [])
    .filter(
      (p) =>
        !p.deletedAt &&
        p.status !== 'Cancelled' &&
        resolveProformaWorkspace(p) === 'acquisition' &&
        p.leadId === leadId,
    )
    .slice()
    .sort((a, b) => (new Date(b.createdAt).getTime() || 0) - (new Date(a.createdAt).getTime() || 0));

  for (const pf of sameLeadProformas) {
    for (const it of pf.items || []) {
      const rate = Number(it.appliedRate) || 0;
      if (rate <= 0) continue;
      const entry: ClientPreviousRateEntry = {
        rate,
        discountPct: Math.max(0, Number(it.discountPct) || 0),
        freeQty: Math.max(0, Number(it.freeQty) || 0),
        qty: Math.max(0, Number(it.qty) || 0),
        date: pf.createdAt || '',
        refNo: pf.proformaNumber || 'LPI',
        source: 'proforma',
      };
      if (it.productId && !map.has(`id:${it.productId}`)) {
        map.set(`id:${it.productId}`, entry);
      }
      const bn = normProductKey(it.brandName);
      if (bn && !map.has(`name:${bn}`)) {
        map.set(`name:${bn}`, entry);
      }
    }
  }

  return map;
}

export function buildClientRateMemoryMap(
  customerId: string,
  invoices: Invoice[],
  proformas: LeadProforma[],
): Map<string, ClientPreviousRateEntry> {
  const map = new Map<string, ClientPreviousRateEntry>();
  if (!customerId) return map;

  const setIfNewer = (key: string, entry: ClientPreviousRateEntry) => {
    if (!key || !(entry.rate > 0)) return;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, entry);
      return;
    }
    // Invoices always beat proformas when the client was actually billed
    if (existing.source === 'proforma' && entry.source === 'invoice') {
      map.set(key, entry);
      return;
    }
    if (existing.source === entry.source) {
      const existingMs = new Date(existing.date).getTime() || 0;
      const entryMs = new Date(entry.date).getTime() || 0;
      if (entryMs > existingMs) {
        map.set(key, entry);
      }
    }
  };

  // 1. Scan billed invoices (newest first)
  const customerInvoices = invoices
    .filter((inv) => inv.customerId === customerId)
    .slice()
    .sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0));

  for (const inv of customerInvoices) {
    const invDate = inv.date || inv.createdAt || '';
    const invRef = inv.invoiceNo || 'Invoice';

    if (Array.isArray(inv.lineItems)) {
      for (const li of inv.lineItems) {
        const rate = Number(li.rate) || 0;
        if (rate <= 0) continue;
        const entry: ClientPreviousRateEntry = {
          rate,
          discountPct: Math.max(0, Number(li.discountPct) || 0),
          freeQty: Math.max(0, Number(li.freeQty) || 0),
          qty: Math.max(0, Number(li.qty) || 0),
          date: invDate,
          refNo: invRef,
          source: 'invoice',
        };
        if (li.productId) setIfNewer(`id:${li.productId}`, entry);
        const bn = normProductKey(li.brandName);
        if (bn) setIfNewer(`name:${bn}`, entry);
      }
    }

    if (Array.isArray(inv.items)) {
      for (const it of inv.items) {
        const rate = Number(it.rate) || 0;
        if (rate <= 0) continue;
        const bn = normProductKey(it.productName);
        if (!bn) continue;
        setIfNewer(`name:${bn}`, {
          rate,
          discountPct: 0,
          freeQty: 0,
          qty: Math.max(0, Number(it.quantity) || 0),
          date: invDate,
          refNo: invRef,
          source: 'invoice',
        });
      }
    }
  }

  // 2. Scan saved non-deleted proformas for this client (fallback if SKU not yet billed)
  const customerProformas = proformas
    .filter((p) => p.customerId === customerId && !p.deletedAt)
    .slice()
    .sort((a, b) => (new Date(b.createdAt).getTime() || 0) - (new Date(a.createdAt).getTime() || 0));

  for (const pf of customerProformas) {
    for (const it of pf.items || []) {
      const rate = Number(it.appliedRate) || 0;
      if (rate <= 0) continue;
      const entry: ClientPreviousRateEntry = {
        rate,
        discountPct: Math.max(0, Number(it.discountPct) || 0),
        freeQty: Math.max(0, Number(it.freeQty) || 0),
        qty: Math.max(0, Number(it.qty) || 0),
        date: pf.createdAt || '',
        refNo: pf.proformaNumber || 'PI',
        source: 'proforma',
      };
      if (it.productId) setIfNewer(`id:${it.productId}`, entry);
      const bn = normProductKey(it.brandName);
      if (bn) setIfNewer(`name:${bn}`, entry);
    }
  }

  return map;
}

export function lookupClientPreviousRate(
  rateMemory: Map<string, ClientPreviousRateEntry>,
  productId?: string | null,
  brandName?: string | null,
): ClientPreviousRateEntry | null {
  const byId = productId ? rateMemory.get(`id:${productId}`) || null : null;
  const bn = normProductKey(brandName);
  const byName = bn ? rateMemory.get(`name:${bn}`) || null : null;

  if (byId && !byName) return byId;
  if (byName && !byId) return byName;
  if (!byId && !byName) return null;

  // Prefer actual billed invoice over proforma quote; tie-break by most recent date
  if (byId!.source === 'invoice' && byName!.source === 'proforma') return byId;
  if (byName!.source === 'invoice' && byId!.source === 'proforma') return byName;

  const idMs = new Date(byId!.date).getTime() || 0;
  const nameMs = new Date(byName!.date).getTime() || 0;
  return nameMs > idMs ? byName : byId;
}

export function resolveSmartPartnerRate(params: {
  product: Pick<PitchCatalogProduct, 'id' | 'brandName' | 'pts' | 'ptr' | 'mrp'>;
  appProductRate?: number;
  clientMemory?: ClientPreviousRateEntry | null;
}): {
  appliedRate: number;
  rateListPrice: number;
  source: RateMemorySource;
  sourceDate?: string;
  sourceRef?: string;
} {
  const { product, appProductRate = 0, clientMemory } = params;
  const rateListPrice =
    Number(product.pts) > 0
      ? Number(product.pts)
      : Number(product.ptr) > 0
        ? Number(product.ptr)
        : Number(appProductRate) > 0
          ? Number(appProductRate)
          : 0;

  if (clientMemory && clientMemory.rate > 0) {
    return {
      appliedRate: round2(clientMemory.rate),
      rateListPrice: round2(rateListPrice),
      source: clientMemory.source === 'invoice' ? 'last_invoice' : 'last_proforma',
      sourceDate: clientMemory.date,
      sourceRef: clientMemory.refNo,
    };
  }

  if (rateListPrice > 0) {
    return {
      appliedRate: round2(rateListPrice),
      rateListPrice: round2(rateListPrice),
      source: 'rate_list',
    };
  }

  return {
    appliedRate: 0,
    rateListPrice: 0,
    source: 'unset',
  };
}

export function round2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function recalcPartnerRow(raw: PartnerProformaRow): PartnerProformaRow {
  const qtyNum =
    raw.qtyInput !== null && raw.qtyInput !== undefined && Number.isFinite(Number(raw.qtyInput)) && Number(raw.qtyInput) > 0
      ? Math.round(Number(raw.qtyInput))
      : null;
  const freeQty = Math.max(0, Math.round(Number(raw.freeQty) || 0));
  const appliedRate = Math.max(0, Number(raw.appliedRate) || 0);
  const discountPct = Math.max(0, Math.min(99, Number(raw.discountPct) || 0));
  const gstPct = Math.max(0, Number(raw.gstPct) || 0);

  const taxableAmount = qtyNum ? round2(qtyNum * appliedRate * (1 - discountPct / 100)) : 0;
  const gstAmount = qtyNum ? round2((taxableAmount * gstPct) / 100) : 0;
  const lineTotal = qtyNum ? round2(taxableAmount + gstAmount) : 0;

  const stdFree = qtyNum ? computeDefaultFreeQty(qtyNum, raw.schemeLabel) : 0;
  const rateLowered = raw.rateListPrice > 0 && appliedRate < raw.rateListPrice - 0.01;
  const requiresApproval = rateLowered || discountPct > 0.01 || (qtyNum ? freeQty > stdFree : false);

  return {
    ...raw,
    qtyInput: qtyNum,
    qty: qtyNum ?? 0,
    freeQty,
    appliedRate,
    discountPct,
    gstPct,
    taxableAmount,
    gstAmount,
    lineTotal,
    requiresApproval,
  };
}

export function createPartnerRowFromProduct(params: {
  rowId: string;
  product: PitchCatalogProduct;
  appProductRate?: number;
  clientMemory?: ClientPreviousRateEntry | null;
}): PartnerProformaRow {
  const { rowId, product, appProductRate, clientMemory } = params;
  const smart = resolveSmartPartnerRate({ product, appProductRate, clientMemory });
  const initialDisc = clientMemory?.discountPct ? Math.min(50, clientMemory.discountPct) : 0;

  return recalcPartnerRow({
    rowId,
    productId: product.id,
    brandName: sanitizePharmaText(product.brandName),
    composition: sanitizePharmaText(product.composition),
    hsnCode: product.hsnCode || '30049099',
    packing: sanitizePharmaText(product.packing),
    mrp: Number(product.mrp) || 0,
    qty: 0,
    qtyInput: null, // CRITICAL: Never pre-fill a default quantity
    freeQty: 0,
    schemeLabel: product.schemeLabel || 'Net',
    standardRate: smart.rateListPrice,
    appliedRate: smart.appliedRate,
    discountPct: initialDisc,
    gstPct: Number(product.gstPercentage) > 0 ? Number(product.gstPercentage) : 5,
    taxableAmount: 0,
    gstAmount: 0,
    lineTotal: 0,
    requiresApproval: false,
    rateSource: smart.source,
    rateSourceDate: smart.sourceDate,
    rateSourceRef: smart.sourceRef,
    rateListPrice: smart.rateListPrice,
    stockQty: product.stockQty ?? null,
    stockStatus: product.stockStatus,
  });
}

export function evaluateRowGuardrail(params: {
  appliedRate: number;
  discountPct: number;
  qtyInput: number | null;
  freeQty: number;
  costSignal?: ProductCostSignal | null;
  serverResult?: ServerGuardrailResult | null;
  isSuperAdmin: boolean;
}): RowGuardrailEvaluation {
  const { appliedRate, discountPct, qtyInput, freeQty, costSignal, serverResult, isSuperAdmin } = params;
  const safeRate = Math.max(0, Number(appliedRate) || 0);
  const safeDisc = Math.max(0, Math.min(99, Number(discountPct) || 0));
  const effectiveRate = round2(safeRate * (1 - safeDisc / 100));

  // Super Admin: instant client-side evaluation if cost signal has real cost
  if (isSuperAdmin && costSignal && costSignal.hasCostData && costSignal.currentCost !== null && costSignal.currentCost > 0) {
    const cost = costSignal.currentCost;
    const marginPct = effectiveRate > 0 ? round2(((effectiveRate - cost) / effectiveRate) * 100) : -100;
    const qty = qtyInput && qtyInput > 0 ? qtyInput : 0;
    const effWithFreeRate = qty > 0 && freeQty > 0 ? effectiveRate * (qty / (qty + freeQty)) : effectiveRate;
    const marginWithFreePct =
      effWithFreeRate > 0 ? round2(((effWithFreeRate - cost) / effWithFreeRate) * 100) : -100;

    let status: RowGuardrailStatus = 'ok';
    let badgeText: string | null = null;
    if (effectiveRate < cost - 0.005) {
      status = 'loss';
      badgeText = `Below Cost (${marginPct.toFixed(1)}%)`;
    } else if (marginPct < LOW_MARGIN_THRESHOLD_PCT) {
      status = 'low_margin';
      badgeText = `Low Margin (${marginPct.toFixed(1)}%)`;
    }

    return {
      status,
      hasCostData: true,
      costIncreased: costSignal.costIncreased,
      costDecreased: costSignal.costDecreased,
      costUpdatedAt: costSignal.costUpdatedAt,
      effectiveRate,
      currentCost: cost,
      previousCost: costSignal.previousCost,
      costChangePct: costSignal.costChangePct,
      marginPct,
      marginWithFreePct,
      badgeText,
    };
  }

  // Non-Super-Admin (or fallback to server RPC result): NEVER expose numeric cost or margin
  if (serverResult) {
    const status = serverResult.status;
    const badgeText =
      status === 'loss'
        ? 'Loss Risk — Rate Below Floor'
        : status === 'low_margin'
          ? 'Low Margin (<25%)'
          : null;

    return {
      status,
      hasCostData: serverResult.hasCostData,
      costIncreased: serverResult.costIncreased || Boolean(costSignal?.costIncreased),
      costDecreased: Boolean(costSignal?.costDecreased),
      costUpdatedAt: serverResult.costUpdatedAt || costSignal?.costUpdatedAt || null,
      effectiveRate,
      currentCost: isSuperAdmin ? serverResult.currentCost : null,
      previousCost: isSuperAdmin ? serverResult.previousCost : null,
      costChangePct: isSuperAdmin ? serverResult.costChangePct : null,
      marginPct: isSuperAdmin ? serverResult.marginPct : null,
      marginWithFreePct: null,
      badgeText,
    };
  }

  return {
    status: 'no_cost_data',
    hasCostData: Boolean(costSignal?.hasCostData),
    costIncreased: Boolean(costSignal?.costIncreased),
    costDecreased: Boolean(costSignal?.costDecreased),
    costUpdatedAt: costSignal?.costUpdatedAt || null,
    effectiveRate,
    currentCost: null,
    previousCost: null,
    costChangePct: null,
    marginPct: null,
    marginWithFreePct: null,
    badgeText: null,
  };
}

export function computePartnerProformaTotals(params: {
  items: PartnerProformaRow[];
  taxType: 'CGST_SGST' | 'IGST';
  freightAmount: number;
  freightGstPct: number;
  billDiscount?: { mode: 'pct' | 'flat'; value: number } | null;
}): PartnerProformaTotals {
  const { items, taxType, billDiscount } = params;
  const freightAmount = Math.max(0, round2(Number(params.freightAmount) || 0));
  const freightGstPct = Math.max(0, Math.min(28, Number(params.freightGstPct) || 0));
  const freightGstAmount = freightAmount > 0 ? round2((freightAmount * freightGstPct) / 100) : 0;

  let subtotalAmount = 0;
  let taxableItemsBeforeBillDisc = 0;
  let freeGoodsValue = 0;
  let totalQty = 0;
  let totalFreeQty = 0;
  let billedLineCount = 0;

  const itemSlabMap = new Map<number, number>();

  for (const raw of items) {
    const row = recalcPartnerRow(raw);
    if (row.qtyInput && row.qtyInput > 0) {
      billedLineCount += 1;
      totalQty += row.qtyInput;
      totalFreeQty += row.freeQty;
      subtotalAmount += round2(row.qtyInput * row.appliedRate);
      taxableItemsBeforeBillDisc += row.taxableAmount;
      freeGoodsValue += round2(row.freeQty * row.appliedRate);
      itemSlabMap.set(row.gstPct, round2((itemSlabMap.get(row.gstPct) || 0) + row.taxableAmount));
    }
  }

  taxableItemsBeforeBillDisc = round2(taxableItemsBeforeBillDisc);
  let cashDiscountAmount = 0;
  if (billDiscount && (Number(billDiscount.value) || 0) > 0 && taxableItemsBeforeBillDisc > 0) {
    const rawVal = Math.max(0, Number(billDiscount.value) || 0);
    cashDiscountAmount =
      billDiscount.mode === 'pct'
        ? round2(Math.min(taxableItemsBeforeBillDisc, (taxableItemsBeforeBillDisc * Math.min(99, rawVal)) / 100))
        : round2(Math.min(taxableItemsBeforeBillDisc, rawVal));
  }

  const taxableItemsAfterBillDisc = round2(Math.max(0, taxableItemsBeforeBillDisc - cashDiscountAmount));
  const slabRatio =
    taxableItemsBeforeBillDisc > 0 && cashDiscountAmount > 0
      ? taxableItemsAfterBillDisc / taxableItemsBeforeBillDisc
      : 1;

  const slabMap = new Map<number, number>();
  for (const [pct, slabVal] of itemSlabMap.entries()) {
    slabMap.set(pct, round2(slabVal * slabRatio));
  }
  const taxableItemsTotal = taxableItemsAfterBillDisc;

  if (freightAmount > 0 && freightGstPct > 0) {
    slabMap.set(freightGstPct, round2((slabMap.get(freightGstPct) || 0) + freightAmount));
  }

  const discountTotal = round2(Math.max(0, subtotalAmount - taxableItemsTotal));
  const combinedTaxable = round2(taxableItemsTotal + freightAmount);

  const gstSlabs: GstSlabSummary[] = Array.from(slabMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([gstPct, taxable]) => {
      const tax = round2((taxable * gstPct) / 100);
      if (taxType === 'CGST_SGST') {
        const half = round2(tax / 2);
        return {
          gstPct,
          taxableAmount: taxable,
          cgstAmount: half,
          sgstAmount: round2(tax - half),
          igstAmount: 0,
          totalTax: tax,
        };
      }
      return {
        gstPct,
        taxableAmount: taxable,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: tax,
        totalTax: tax,
      };
    });

  const cgstAmount =
    taxType === 'CGST_SGST' ? round2(gstSlabs.reduce((s, x) => s + x.cgstAmount, 0)) : 0;
  const sgstAmount =
    taxType === 'CGST_SGST' ? round2(gstSlabs.reduce((s, x) => s + x.sgstAmount, 0)) : 0;
  const igstAmount =
    taxType === 'IGST' ? round2(gstSlabs.reduce((s, x) => s + x.igstAmount, 0)) : 0;
  const totalTaxAmount = round2(cgstAmount + sgstAmount + igstAmount);

  const rawTotal = round2(combinedTaxable + totalTaxAmount);
  const grandTotal = Math.round(rawTotal);
  const roundOff = round2(grandTotal - rawTotal);

  return {
    lineCount: items.length,
    billedLineCount,
    totalQty,
    totalFreeQty,
    subtotalAmount: round2(subtotalAmount),
    discountTotal,
    cashDiscountAmount,
    freeGoodsValue: round2(freeGoodsValue),
    taxableAmount: round2(taxableItemsTotal),
    freightAmount,
    freightGstPct,
    freightGstAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTaxAmount,
    roundOff,
    grandTotal,
    gstSlabs,
  };
}

export function nextWorkspaceProformaNumber(
  existing: LeadProforma[],
  workspaceMode: ProformaWorkspaceMode,
  referenceYear: number = new Date().getFullYear(),
): string {
  const prefix = workspaceMode === 'acquisition' ? 'LPI' : 'PI';
  const prefixRe = workspaceMode === 'acquisition' ? /^LPI-\d{4}-(\d+)$/i : /^PI-\d{4}-(\d+)$/i;
  let maxSeq = workspaceMode === 'acquisition' ? 0 : 100;

  for (const p of existing || []) {
    if (resolveProformaWorkspace(p) !== workspaceMode) continue;
    const rawNo = String(p.proformaNumber || '').trim();
    const strictMatch = rawNo.match(prefixRe);
    if (strictMatch) {
      const n = Number(strictMatch[1]);
      if (Number.isFinite(n) && n > maxSeq && n < 999999) {
        maxSeq = n;
      }
      continue;
    }
    if (workspaceMode === 'partner_crm' && !/^LPI-/i.test(rawNo)) {
      const fallbackMatch = rawNo.match(/(\d+)$/);
      if (fallbackMatch) {
        const n = Number(fallbackMatch[1]);
        if (Number.isFinite(n) && n > maxSeq && n < 999999) {
          maxSeq = n;
        }
      }
    }
  }

  return `${prefix}-${referenceYear}-${String(maxSeq + 1).padStart(4, '0')}`;
}

export function nextPartnerProformaNumber(existing: LeadProforma[]): string {
  return nextWorkspaceProformaNumber(existing, 'partner_crm');
}

export function formatShortDateIN(dateStr?: string | null): string {
  if (!dateStr) return '';
  const dt = new Date(dateStr);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

/**
 * Trade-secret-safe WhatsApp quote summary (STRICTLY Rate & MRP only — zero PTS/PTR/cost/manufacturer).
 */
export function buildPartnerWhatsAppText(
  proforma: LeadProforma,
  company: EnterpriseSettings['company'],
): string {
  const validDate = new Date(
    new Date(proforma.createdAt || Date.now()).getTime() + (proforma.validityDays || 7) * 86_400_000,
  ).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const itemLines = proforma.items.map((it, idx) => {
    const freeStr = it.freeQty > 0 ? ` + ${it.freeQty} Free` : '';
    const discStr = it.discountPct > 0 ? ` (-${it.discountPct}%)` : '';
    return `${idx + 1}. *${sanitizePharmaText(it.brandName)}* (${sanitizePharmaText(it.packing)})\n   Qty: *${it.qty}${freeStr}* | Rate: *${formatINR(it.appliedRate)}*${discStr} | MRP: ${it.mrp ? formatINR(it.mrp) : '—'} | GST ${it.gstPct}% = *${formatINR(it.lineTotal)}*`;
  });

  const freightLine =
    (proforma.freightAmount || 0) > 0
      ? `Freight: ${formatINR(proforma.freightAmount || 0)}${proforma.freightGstPct ? ` (+${proforma.freightGstPct}% GST)` : ''}${proforma.freightNote ? ` · ${proforma.freightNote}` : ''}`
      : null;

  const isAcquisition = resolveProformaWorkspace(proforma) === 'acquisition';
  const docLabel = isAcquisition ? 'LPI No' : 'PI No';

  return [
    `*${company.legalCompanyName || 'MADROSC PHARMA'} — ${isAcquisition ? 'LEAD PROFORMA QUOTE' : 'PROFORMA INVOICE'}*`,
    `${docLabel}: *${proforma.proformaNumber}* | Valid Till: *${validDate}*`,
    `Bill To: *${proforma.billToFirm}* (${[proforma.billToDistrict, proforma.billToState].filter(Boolean).join(', ')})`,
    `--------------------------------`,
    ...itemLines,
    `--------------------------------`,
    `Taxable Value: ${formatINR(proforma.taxableAmount)}`,
    freightLine,
    proforma.taxType === 'CGST_SGST'
      ? `CGST: ${formatINR(proforma.cgstAmount)} | SGST: ${formatINR(proforma.sgstAmount)}`
      : `IGST: ${formatINR(proforma.igstAmount)}`,
    `*GRAND TOTAL: ${formatINR(proforma.grandTotal)}*`,
    `(${numberToIndianWords(proforma.grandTotal)})`,
    ``,
    `Payment: ${proforma.paymentTerms}`,
    company.bankName
      ? `Bank: ${company.bankName} | A/C: ${company.bankAccountNumber} | IFSC: ${company.bankIfsc}${company.upiId ? ` | UPI: ${company.upiId}` : ''}`
      : null,
    ``,
    `Reply *CONFIRM* to book dispatch.`,
  ]
    .filter((x): x is string => Boolean(x !== null))
    .join('\n');
}

/**
 * Trade-secret-safe Excel export (STRICTLY Rate & MRP only — zero PTS/PTR/cost/manufacturer).
 */
export async function exportPartnerProformaXlsx(
  proforma: LeadProforma,
  company: EnterpriseSettings['company'],
): Promise<void> {
  const XLSX = await import('xlsx');
  const rows: (string | number)[][] = [
    [company.legalCompanyName || 'Madrosc Pharma', '', '', '', '', '', '', '', '', '', ''],
    [`Proforma Invoice: ${proforma.proformaNumber}`, `Date: ${formatShortDateIN(proforma.createdAt)}`, `Bill To: ${proforma.billToFirm}`, `GSTIN: ${proforma.billToGstin || 'Pending'}`],
    [],
    ['#', 'Brand Name', 'Composition', 'HSN', 'Pack', 'Qty', 'Free', 'MRP (₹)', 'Rate (₹)', 'Disc %', 'GST %', 'Taxable (₹)', 'Line Total (₹)'],
    ...proforma.items.map((it, idx) => [
      idx + 1,
      sanitizePharmaText(it.brandName),
      sanitizePharmaText(it.composition),
      it.hsnCode || '30049099',
      sanitizePharmaText(it.packing),
      it.qty,
      it.freeQty,
      Number(it.mrp) || 0,
      Number(it.appliedRate) || 0,
      Number(it.discountPct) || 0,
      Number(it.gstPct) || 0,
      Number(it.taxableAmount) || 0,
      Number(it.lineTotal) || 0,
    ]),
    [],
    ['', '', '', '', '', '', '', '', '', '', '', 'Subtotal (₹)', proforma.subtotalAmount],
    ...(round2(Math.max(0, (proforma.subtotalAmount || 0) - (proforma.taxableAmount || 0))) > 0
      ? [['', '', '', '', '', '', '', '', '', '', '', 'Discount (₹)', -round2(Math.max(0, (proforma.subtotalAmount || 0) - (proforma.taxableAmount || 0)))]]
      : []),
    ['', '', '', '', '', '', '', '', '', '', '', 'Taxable (₹)', proforma.taxableAmount],
    ['', '', '', '', '', '', '', '', '', '', '', 'Freight (₹)', proforma.freightAmount || 0],
    ...(proforma.taxType === 'CGST_SGST'
      ? [
          ['', '', '', '', '', '', '', '', '', '', '', 'CGST (₹)', proforma.cgstAmount],
          ['', '', '', '', '', '', '', '', '', '', '', 'SGST (₹)', proforma.sgstAmount],
        ]
      : [['', '', '', '', '', '', '', '', '', '', '', 'IGST (₹)', proforma.igstAmount]]),
    ['', '', '', '', '', '', '', '', '', '', '', 'Round Off (₹)', proforma.roundOff],
    ['', '', '', '', '', '', '', '', '', '', '', 'GRAND TOTAL (₹)', proforma.grandTotal],
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 4 },
    { wch: 24 },
    { wch: 32 },
    { wch: 10 },
    { wch: 12 },
    { wch: 8 },
    { wch: 7 },
    { wch: 11 },
    { wch: 11 },
    { wch: 8 },
    { wch: 8 },
    { wch: 13 },
    { wch: 14 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Proforma');
  XLSX.writeFile(wb, `${proforma.proformaNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
}
