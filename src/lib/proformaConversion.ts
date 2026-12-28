import type {
  Customer,
  CustomerTerritory,
  Invoice,
  InvoiceItem,
  InvoiceLineItem,
  Lead,
  LeadProforma,
} from '../types';

const DAY_MS = 86_400_000;

export function getIstTodayYmd(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  return ist.toISOString().slice(0, 10);
}

export function normalizeDistrictKeyClient(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function normalizeBillRefClient(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Hard UI/Domain guard: blocks double-conversion on already converted,
 * cancelled, deleted, or empty proformas.
 */
export function canConvertProformaRecord(p: LeadProforma | null | undefined): boolean {
  if (!p) return false;
  if (p.deletedAt) return false;
  if (p.status === 'Cancelled' || p.status === 'Converted') return false;
  if (p.convertedSaleId || p.convertedInvoiceId) return false;
  const validItems = (p.items || []).filter((it) => (Number(it.qty) || 0) > 0);
  return validItems.length > 0;
}

export interface MonopolyConflictDetail {
  state: string;
  district: string;
  holderName: string;
  holderType: 'customer' | 'lead';
}

export function checkDistrictMonopolyConflicts(params: {
  selectedDistricts: Array<{ state: string; district: string }>;
  isMonopoly: boolean;
  customers: Customer[];
  customerTerritories?: CustomerTerritory[];
  leads?: Lead[];
  excludeLeadId?: string;
}): { hasConflict: boolean; conflicts: MonopolyConflictDetail[] } {
  const {
    selectedDistricts,
    isMonopoly,
    customers,
    customerTerritories = [],
    leads = [],
    excludeLeadId,
  } = params;

  if (!isMonopoly || selectedDistricts.length === 0) {
    return { hasConflict: false, conflicts: [] };
  }

  const custById = new Map<string, Customer>(customers.map((c) => [c.id, c]));
  const conflicts: MonopolyConflictDetail[] = [];
  const seenKey = new Set<string>();

  for (const sel of selectedDistricts) {
    const stLow = (sel.state || '').trim().toLowerCase();
    const dKey = normalizeDistrictKeyClient(sel.district);
    if (!stLow || !dKey) continue;
    const dedup = `${stLow}|${dKey}`;
    if (seenKey.has(dedup)) continue;
    seenKey.add(dedup);

    let holderName: string | null = null;
    let holderType: 'customer' | 'lead' = 'customer';

    // 1. Check multi-district customer_territories rows first
    for (const ct of customerTerritories) {
      if (ct.monopolyStatus !== 'Monopoly') continue;
      if ((ct.state || '').trim().toLowerCase() !== stLow) continue;
      if (normalizeDistrictKeyClient(ct.district) !== dKey) continue;
      const parentCust = ct.customerId ? custById.get(ct.customerId) : undefined;
      if (parentCust && parentCust.tier === 'Dead') continue;
      holderName = parentCust?.firmName || parentCust?.name || 'Existing Partner';
      holderType = 'customer';
      break;
    }

    // 2. Fallback to primary state/district on public.customers
    if (!holderName) {
      for (const c of customers) {
        if (c.tier === 'Dead' || c.monopolyStatus !== 'Monopoly') continue;
        if ((c.state || '').trim().toLowerCase() !== stLow) continue;
        if (normalizeDistrictKeyClient(c.district) !== dKey) continue;
        holderName = c.firmName || c.name || 'Existing Partner';
        holderType = 'customer';
        break;
      }
    }

    // 3. Warn if another active lead holds an unexpired Monopoly Reserved hold
    if (!holderName) {
      const nowMs = Date.now();
      for (const l of leads) {
        if (excludeLeadId && l.id === excludeLeadId) continue;
        if (l.stage === 'Converted' || l.stage === 'Lost') continue;
        if (l.territoryLockType !== 'Monopoly') continue;
        const expMs = l.monopolyReservedUntil ? new Date(l.monopolyReservedUntil).getTime() : 0;
        if (!(l.stage === 'Monopoly Reserved' || (expMs > nowMs))) continue;
        if ((l.state || '').trim().toLowerCase() !== stLow) continue;
        if (normalizeDistrictKeyClient(l.district) !== dKey) continue;
        holderName = `${l.firmName} (Lead · ${l.assignedTo})`;
        holderType = 'lead';
        break;
      }
    }

    if (holderName) {
      conflicts.push({
        state: sel.state,
        district: sel.district,
        holderName,
        holderType,
      });
    }
  }

  return {
    hasConflict: conflicts.length > 0,
    conflicts,
  };
}

export interface ProvisionalMargMatchResult {
  action: 'update_exact' | 'reconcile_provisional' | 'insert_new';
  invoice: Invoice | null;
}

/**
 * Pure Anti-Double-Count Matcher used by Marg Daily Sync & Marg Reconciliation Wizard:
 * 1. Exact bill/voucher ref match -> updates existing row.
 * 2. Else checks un-reconciled `isProvisionalCrmSale` rows for SAME customer within +-7 days and +-Rs. 5 -> upgrades & stamps official Marg Bill No.
 * 3. Else returns `insert_new`.
 */
export function matchProvisionalCrmSaleForMargSync(params: {
  customerId: string;
  margInvoiceNo: string;
  margDateIso: string;
  margAmount: number;
  customerInvoices: Invoice[];
}): ProvisionalMargMatchResult {
  const { customerId, margInvoiceNo, margDateIso, margAmount, customerInvoices } = params;
  const targetRef = normalizeBillRefClient(margInvoiceNo);
  const activeInvoices = (customerInvoices || []).filter(
    (inv) =>
      inv.customerId === customerId &&
      inv.reconciliationSource !== 'SUPERSEDED_BY_MARG',
  );

  if (targetRef) {
    const exact = activeInvoices.find(
      (inv) =>
        normalizeBillRefClient(inv.invoiceNo) === targetRef ||
        normalizeBillRefClient(inv.margVoucherRef) === targetRef,
    );
    if (exact) {
      return { action: 'update_exact', invoice: exact };
    }
  }

  const margMs = new Date(`${margDateIso.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(margMs)) {
    return { action: 'insert_new', invoice: null };
  }

  const provisionalCandidates = activeInvoices
    .filter((inv) => Boolean(inv.isProvisionalCrmSale))
    .map((inv) => {
      const invDateIso = String(inv.date || '').slice(0, 10);
      const invMs = new Date(`${invDateIso}T00:00:00`).getTime();
      const dayDiff = Number.isNaN(invMs) ? Infinity : Math.abs(invMs - margMs) / DAY_MS;
      const amtDiff = Math.abs((Number(inv.totalAmount) || 0) - margAmount);
      return { inv, dayDiff, amtDiff };
    })
    .filter((c) => c.dayDiff <= 7 && c.amtDiff <= 5)
    .sort((a, b) => a.amtDiff - b.amtDiff || a.dayDiff - b.dayDiff);

  if (provisionalCandidates.length > 0) {
    return { action: 'reconcile_provisional', invoice: provisionalCandidates[0].inv };
  }

  return { action: 'insert_new', invoice: null };
}

/**
 * Pure mapper converting a Proforma Invoice (PI or LPI) into a Partner Invoice with
 * populated `items` (velocity/analytics) and `lineItems` (billing history/rate memory).
 * Strictly Rate & MRP only — never touches purchase cost or manufacturer metadata.
 */
export function buildConvertedInvoiceFromProforma(params: {
  proforma: LeadProforma;
  customerId: string;
  invoiceId?: string;
  saleDateIso: string;
  margBillNo?: string | null;
  isDemo: boolean;
}): Invoice {
  const { proforma, customerId, invoiceId, saleDateIso, margBillNo, isDemo } = params;
  const cleanMargBill = margBillNo && margBillNo.trim() ? margBillNo.trim() : undefined;
  const isProvisional = !cleanMargBill;
  const resolvedInvId = invoiceId || `inv-pi-${Date.now()}`;
  const validRows = (proforma.items || []).filter((it) => (Number(it.qty) || 0) > 0);

  const items: InvoiceItem[] = validRows.map((it, idx) => {
    const qty = Math.max(0, Number(it.qty) || 0);
    const rate = Math.max(0, Number(it.appliedRate) || Number(it.standardRate) || 0);
    const discPct = Math.max(0, Number(it.discountPct) || 0);
    const netRate = Math.round(rate * (1 - discPct / 100) * 100) / 100;
    const netAmt =
      Math.round((Number(it.taxableAmount) || qty * netRate) * 100) / 100;
    return {
      id: `${resolvedInvId}-ii-${idx}`,
      invoiceId: resolvedInvId,
      productName: it.brandName,
      pack: it.packing || '10x10',
      quantity: qty,
      rate: netRate,
      amount: netAmt,
    };
  });

  const lineItems: InvoiceLineItem[] = validRows.map((it, idx) => ({
    id: `${resolvedInvId}-ili-${idx}`,
    invoiceId: resolvedInvId,
    customerId,
    productId: it.productId || null,
    brandName: it.brandName,
    qty: Math.max(0, Number(it.qty) || 0),
    freeQty: Math.max(0, Number(it.freeQty) || 0),
    rate: Math.max(0, Number(it.appliedRate) || Number(it.standardRate) || 0),
    discountPct: Math.max(0, Number(it.discountPct) || 0),
    gstPct: Number(it.gstPct) || 5,
    lineTotal: Math.round((Number(it.lineTotal) || 0) * 100) / 100,
    unitLandingCostSnapshot: null,
    dataSource: isProvisional ? 'proforma_conversion' : 'marg_erp',
    isProvisional,
    isSuperseded: false,
    skuSource: isProvisional ? 'proforma_reference' : 'marg_erp',
    isDemo,
    createdAt: new Date().toISOString(),
  }));

  const gstAmount =
    Math.round(
      ((Number(proforma.cgstAmount) || 0) +
        (Number(proforma.sgstAmount) || 0) +
        (Number(proforma.igstAmount) || 0) +
        (Number(proforma.freightGstAmount) || 0)) *
        100,
    ) / 100;

  return {
    id: resolvedInvId,
    customerId,
    invoiceNo: cleanMargBill || proforma.proformaNumber,
    date: saleDateIso.slice(0, 10),
    totalAmount: Math.round((Number(proforma.grandTotal) || 0) * 100) / 100,
    taxableAmount: Math.round((Number(proforma.taxableAmount) || 0) * 100) / 100,
    gstAmount,
    transportLr: proforma.freightNote || undefined,
    sourceTag: isProvisional ? 'CRM Proforma Sale' : 'Marg ERP Import',
    reconciliationSource: isProvisional ? 'CRM' : 'MARG_RECONCILED',
    margVoucherRef: cleanMargBill,
    sourceProformaId: proforma.id,
    isProvisionalCrmSale: isProvisional,
    dataSource: isProvisional ? 'proforma_conversion' : 'marg_erp',
    isProvisional,
    isSuperseded: false,
    isDemo,
    items,
    lineItems,
    createdAt: new Date().toISOString(),
  };
}
