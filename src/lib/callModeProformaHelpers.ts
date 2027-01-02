import type { LeadProforma } from '../types';
import { getProformaValidityInfo, type ProformaValidityInfo } from './proformaCommandHub';

export type EntityProformaCategory = 'pending' | 'expired' | 'converted' | 'cancelled';
export type EntityProformaFilter = 'all' | 'pending' | 'converted' | 'cancelled';

export interface ClassifiedEntityProforma {
  proforma: LeadProforma;
  category: EntityProformaCategory;
  statusLabel: string;
  isOpenActionable: boolean;
  validity: ProformaValidityInfo;
}

export interface EntityProformaMetrics {
  totalCount: number;
  totalActiveValue: number;
  pendingCount: number;
  pendingValue: number;
  expiredCount: number;
  expiredValue: number;
  expiringSoonCount: number;
  openCount: number;
  openValue: number;
  convertedCount: number;
  convertedValue: number;
  cancelledCount: number;
  latestOpen: LeadProforma | null;
}

function parseMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Classifies a customer/lead proforma into clear executive lifecycle buckets.
 * Pending = Draft / Pending Approval / Sent / Shared / Accepted / Approved (not expired).
 * Open Actionable = Pending + Expired (anything neither Converted nor Cancelled).
 */
export function classifyEntityProforma(
  proforma: LeadProforma,
  referenceDate: Date = new Date(),
): ClassifiedEntityProforma {
  const validity = getProformaValidityInfo(proforma, referenceDate);

  if (proforma.status === 'Cancelled') {
    return {
      proforma,
      category: 'cancelled',
      statusLabel: 'Cancelled',
      isOpenActionable: false,
      validity,
    };
  }

  if (proforma.status === 'Converted') {
    return {
      proforma,
      category: 'converted',
      statusLabel: 'Converted',
      isOpenActionable: false,
      validity,
    };
  }

  if (validity.isExpired) {
    return {
      proforma,
      category: 'expired',
      statusLabel: 'Pending · Expired',
      isOpenActionable: true,
      validity,
    };
  }

  const shortStatus =
    proforma.status === 'Pending Approval'
      ? 'Approval Pending'
      : proforma.status === 'Shared'
        ? 'Sent'
        : proforma.status;

  return {
    proforma,
    category: 'pending',
    statusLabel:
      proforma.status === 'Pending Approval' ? shortStatus : `Pending · ${shortStatus}`,
    isOpenActionable: true,
    validity,
  };
}

export function computeEntityProformaMetrics(
  proformas: LeadProforma[],
  referenceDate: Date = new Date(),
): EntityProformaMetrics {
  let totalCount = 0;
  let totalActiveValue = 0;
  let pendingCount = 0;
  let pendingValue = 0;
  let expiredCount = 0;
  let expiredValue = 0;
  let expiringSoonCount = 0;
  let convertedCount = 0;
  let convertedValue = 0;
  let cancelledCount = 0;
  let latestOpen: LeadProforma | null = null;
  let latestOpenMs = -1;

  for (const pf of proformas || []) {
    if (pf.deletedAt) continue;
    totalCount += 1;
    const val = Number(pf.grandTotal) || 0;
    const info = classifyEntityProforma(pf, referenceDate);

    if (info.category === 'cancelled') {
      cancelledCount += 1;
      continue;
    }

    totalActiveValue += val;

    if (info.category === 'converted') {
      convertedCount += 1;
      convertedValue += val;
      continue;
    }

    if (info.category === 'expired') {
      expiredCount += 1;
      expiredValue += val;
    } else {
      pendingCount += 1;
      pendingValue += val;
      if (info.validity.isExpiringSoon) {
        expiringSoonCount += 1;
      }
    }

    const ts = parseMs(pf.createdAt);
    if (ts > latestOpenMs) {
      latestOpenMs = ts;
      latestOpen = pf;
    }
  }

  return {
    totalCount,
    totalActiveValue: Math.round(totalActiveValue * 100) / 100,
    pendingCount,
    pendingValue: Math.round(pendingValue * 100) / 100,
    expiredCount,
    expiredValue: Math.round(expiredValue * 100) / 100,
    expiringSoonCount,
    openCount: pendingCount + expiredCount,
    openValue: Math.round((pendingValue + expiredValue) * 100) / 100,
    convertedCount,
    convertedValue: Math.round(convertedValue * 100) / 100,
    cancelledCount,
    latestOpen,
  };
}

/**
 * Filters by lifecycle tab + search query (PI/LPI No., brand name, notes, Marg Bill #).
 * On `all`, prioritizes open actionable (Pending / Expired) rows first, newest-first inside each bucket.
 */
export function filterAndSortEntityProformas(
  proformas: LeadProforma[],
  filter: EntityProformaFilter,
  query: string,
  referenceDate: Date = new Date(),
): ClassifiedEntityProforma[] {
  const q = query.trim().toLowerCase();

  const bucketRank = (c: EntityProformaCategory): number => {
    if (c === 'pending') return 0;
    if (c === 'expired') return 1;
    if (c === 'converted') return 2;
    return 3;
  };

  return (proformas || [])
    .filter((pf) => !pf.deletedAt)
    .map((pf) => classifyEntityProforma(pf, referenceDate))
    .filter((item) => {
      if (filter === 'pending' && !item.isOpenActionable) return false;
      if (filter === 'converted' && item.category !== 'converted') return false;
      if (filter === 'cancelled' && item.category !== 'cancelled') return false;

      if (!q) return true;
      const pf = item.proforma;
      if ((pf.proformaNumber || '').toLowerCase().includes(q)) return true;
      if ((pf.status || '').toLowerCase().includes(q)) return true;
      if ((pf.margBillNo || '').toLowerCase().includes(q)) return true;
      if ((pf.cancelReason || '').toLowerCase().includes(q)) return true;
      if ((pf.notes || '').toLowerCase().includes(q)) return true;
      return (pf.items || []).some(
        (it) =>
          (it.brandName || '').toLowerCase().includes(q) ||
          (it.composition || '').toLowerCase().includes(q),
      );
    })
    .sort((a, b) => {
      if (filter === 'all') {
        const ra = bucketRank(a.category);
        const rb = bucketRank(b.category);
        if (ra !== rb) return ra - rb;
      }
      return parseMs(b.proforma.createdAt) - parseMs(a.proforma.createdAt);
    });
}

export function summarizeProformaItemsPreview(
  proforma: Pick<LeadProforma, 'items'>,
  maxBrands = 2,
): { skuCount: number; totalQty: number; freeQty: number; brandsText: string } {
  const items = proforma.items || [];
  let totalQty = 0;
  let freeQty = 0;
  const brandNames: string[] = [];

  for (const it of items) {
    totalQty += Number(it.qty) || 0;
    freeQty += Number(it.freeQty) || 0;
    const brand = String(it.brandName || '').trim();
    if (brand && !brandNames.includes(brand)) {
      brandNames.push(brand);
    }
  }

  const shown = brandNames.slice(0, maxBrands);
  const remaining = Math.max(0, brandNames.length - shown.length);
  const brandsText =
    shown.length === 0
      ? 'No items'
      : remaining > 0
        ? `${shown.join(', ')} +${remaining} more`
        : shown.join(', ');

  return { skuCount: items.length, totalQty, freeQty, brandsText };
}
