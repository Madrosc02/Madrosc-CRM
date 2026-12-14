import type { Customer, MonopolyStatus } from '../types';
import {
  indianStates,
  indianStatesAndDistricts,
  resolveMasterStateName,
  UNION_TERRITORIES,
} from '../data/indianStatesAndDistricts';
import { PRIORITY_TARGET_STATES } from './analyticsHubEngine';
import { normalizeMonopolyStatus, normalizeTerritoryPart } from './partnerMetadata';

export interface TerritoryConflict {
  conflictCustomer: Customer;
  state: string;
  district: string;
}

export interface DistrictPartnerAllocation {
  customerId: string;
  firmName: string;
  tier: Customer['tier'];
  monopolyStatus: MonopolyStatus;
  revenueMTD: number;
  avg6MoSales: number;
  customer: Customer;
}

export type DistrictOccupancyType = 'Monopoly' | 'Non-Monopoly' | 'Vacant';

export interface DistrictAllocationCell {
  state: string;
  district: string;
  occupancyType: DistrictOccupancyType;
  monopolyPartners: DistrictPartnerAllocation[];
  nonMonopolyPartners: DistrictPartnerAllocation[];
  monopolyBusiness: number;
  nonMonopolyBusiness: number;
  combinedBusiness: number;
  partnerCount: number;
}

export interface StateTerritoryCommandRow {
  state: string;
  isUT: boolean;
  totalDistricts: number;
  monopolyCount: number;
  nonMonopolyCount: number;
  vacantCount: number;
  monopolyBusiness: number;
  nonMonopolyBusiness: number;
  combinedBusiness: number;
  monopolySharePct: number;
  nonMonopolyPartnerCount: number;
  districts: DistrictAllocationCell[];
}

export interface TerritoryCommandSummary {
  rows: StateTerritoryCommandRow[];
  totalDistricts: number;
  monopolyDistrictCount: number;
  nonMonopolyDistrictCount: number;
  nonMonopolyPartnerCount: number;
  vacantDistrictCount: number;
  monopolyBusinessTotal: number;
  nonMonopolyBusinessTotal: number;
  combinedBusinessTotal: number;
  vacantDistrictsList: Array<{
    state: string;
    district: string;
    isUT: boolean;
    nonMonopolyPartners: number;
    nonMonopolyBusiness: number;
  }>;
}

export function normalizeDistrictKey(raw?: string | null): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function resolveMasterDistrictName(stateName: string, rawDistrict?: string | null): string {
  const clean = normalizeTerritoryPart(rawDistrict);
  if (!clean) return '';
  const masterList = indianStatesAndDistricts[stateName] || [];
  if (masterList.length === 0) return clean;

  const targetTok = normalizeDistrictKey(clean);
  if (!targetTok) return clean;

  const exact = masterList.find((d) => d.toLowerCase() === clean.toLowerCase());
  if (exact) return exact;

  const tokenExact = masterList.find((d) => normalizeDistrictKey(d) === targetTok);
  if (tokenExact) return tokenExact;

  const partial = masterList.find((d) => {
    const dt = normalizeDistrictKey(d);
    return dt.includes(targetTok) || targetTok.includes(dt);
  });
  return partial || clean;
}

/**
 * Collects all normalized (state, district, monopolyStatus) allocations owned by a customer,
 * combining the primary record and any multi-district rows in `customer.territories`.
 */
export function getCustomerAllocations(
  customer: Customer,
): Array<{ state: string; district: string; monopolyStatus: MonopolyStatus; isPrimary: boolean }> {
  const seen = new Map<string, { state: string; district: string; monopolyStatus: MonopolyStatus; isPrimary: boolean }>();

  const push = (
    rawState?: string | null,
    rawDistrict?: string | null,
    rawType?: string | null,
    isPrimary = false,
  ) => {
    const state = resolveMasterStateName(normalizeTerritoryPart(rawState)) || normalizeTerritoryPart(rawState);
    const district = resolveMasterDistrictName(state, rawDistrict);
    if (!state || !district) return;
    const monopolyStatus = normalizeMonopolyStatus(rawType);
    const key = `${state.toLowerCase()}::${normalizeDistrictKey(district)}`;
    const existing = seen.get(key);
    if (!existing || (monopolyStatus === 'Monopoly' && existing.monopolyStatus !== 'Monopoly')) {
      seen.set(key, { state, district, monopolyStatus, isPrimary });
    }
  };

  push(customer.state, customer.district, customer.monopolyStatus, true);
  for (const terr of customer.territories || []) {
    push(terr.state, terr.district, terr.monopolyStatus, false);
  }

  return Array.from(seen.values());
}

/**
 * Strict Validation Guard:
 * Blocks assigning a second active 'Monopoly' partner to an already-occupied Monopoly district.
 * Always permits assigning multiple partners when `targetType === 'Non-Monopoly'`.
 */
export function findMonopolyDistrictConflict(params: {
  customers: Customer[];
  targetState?: string | null;
  targetDistrict?: string | null;
  targetType?: string | null;
  excludeCustomerId?: string | null;
}): TerritoryConflict | null {
  const { customers, targetState, targetDistrict, targetType, excludeCustomerId } = params;
  if (normalizeMonopolyStatus(targetType) !== 'Monopoly') {
    return null;
  }

  const canonicalState = resolveMasterStateName(normalizeTerritoryPart(targetState)) || normalizeTerritoryPart(targetState);
  const canonicalDistrict = resolveMasterDistrictName(canonicalState, targetDistrict);
  const targetDistKey = normalizeDistrictKey(canonicalDistrict);
  if (!canonicalState || !targetDistKey) return null;

  for (const customer of customers) {
    if (excludeCustomerId && customer.id === excludeCustomerId) continue;
    if (customer.tier === 'Dead') continue;

    const allocs = getCustomerAllocations(customer);
    const conflict = allocs.find(
      (a) =>
        a.monopolyStatus === 'Monopoly' &&
        a.state.toLowerCase() === canonicalState.toLowerCase() &&
        (normalizeDistrictKey(a.district) === targetDistKey ||
          normalizeDistrictKey(a.district).includes(targetDistKey) ||
          targetDistKey.includes(normalizeDistrictKey(a.district))),
    );

    if (conflict) {
      return {
        conflictCustomer: customer,
        state: canonicalState,
        district: canonicalDistrict || conflict.district,
      };
    }
  }

  return null;
}

/**
 * Computes full Monopoly vs. Non-Monopoly vs. Vacant district command metrics across
 * either all 36 Indian States & UTs or the active Priority Target States.
 */
export function computeTerritoryCommandData(params: {
  customers: Customer[];
  scopeMode?: 'all36' | 'priority';
}): TerritoryCommandSummary {
  const { customers, scopeMode = 'all36' } = params;
  const targetStates =
    scopeMode === 'priority' ? [...PRIORITY_TARGET_STATES] : [...indianStates];

  // Build map: state -> districtToken -> allocations[]
  const allocMap = new Map<string, Map<string, DistrictPartnerAllocation[]>>();

  const ensureDistrictList = (state: string, distToken: string) => {
    if (!allocMap.has(state)) allocMap.set(state, new Map());
    const stMap = allocMap.get(state)!;
    if (!stMap.has(distToken)) stMap.set(distToken, []);
    return stMap.get(distToken)!;
  };

  for (const customer of customers) {
    if (customer.tier === 'Dead') continue;
    const allocs = getCustomerAllocations(customer);
    const allocationCount = Math.max(1, allocs.length);
    const partnerRevMtd = Math.round(Number(customer.salesThisMonth) || 0);
    const partnerAvg6Mo = Math.round(Number(customer.avg6MoSales) || 0);
    const effectiveRevenue = partnerRevMtd > 0 ? partnerRevMtd : 0;

    // Split partner revenue proportionally if partner covers multiple explicit territories without double-counting
    const shareDivisor = allocationCount;

    for (const alloc of allocs) {
      const token = normalizeDistrictKey(alloc.district);
      if (!alloc.state || !token) continue;
      const list = ensureDistrictList(alloc.state, token);
      if (list.some((item) => item.customerId === customer.id)) continue;

      list.push({
        customerId: customer.id,
        firmName: customer.firmName || customer.name,
        tier: customer.tier,
        monopolyStatus: alloc.monopolyStatus,
        revenueMTD: Math.round(effectiveRevenue / shareDivisor),
        avg6MoSales: Math.round(partnerAvg6Mo / shareDivisor),
        customer,
      });
    }
  }

  const rows: StateTerritoryCommandRow[] = targetStates
    .filter((st) => Boolean(indianStatesAndDistricts[st]))
    .map((state) => {
      const masterDistricts = indianStatesAndDistricts[state] || [];
      const stAllocMap = allocMap.get(state) || new Map<string, DistrictPartnerAllocation[]>();

      const districts: DistrictAllocationCell[] = masterDistricts.map((dist) => {
        const distToken = normalizeDistrictKey(dist);
        const matchedAllocations: DistrictPartnerAllocation[] = [];
        const seenCustomerIds = new Set<string>();

        for (const [tok, partners] of stAllocMap.entries()) {
          if (tok === distToken || tok.includes(distToken) || distToken.includes(tok)) {
            for (const p of partners) {
              if (!seenCustomerIds.has(p.customerId)) {
                seenCustomerIds.add(p.customerId);
                matchedAllocations.push(p);
              }
            }
          }
        }

        const monopolyPartners = matchedAllocations.filter((p) => p.monopolyStatus === 'Monopoly');
        const nonMonopolyPartners = matchedAllocations.filter((p) => p.monopolyStatus !== 'Monopoly');

        const monopolyBusiness = monopolyPartners.reduce((s, p) => s + p.revenueMTD, 0);
        const nonMonopolyBusiness = nonMonopolyPartners.reduce((s, p) => s + p.revenueMTD, 0);
        const combinedBusiness = monopolyBusiness + nonMonopolyBusiness;

        const occupancyType: DistrictOccupancyType =
          monopolyPartners.length > 0
            ? 'Monopoly'
            : nonMonopolyPartners.length > 0
              ? 'Non-Monopoly'
              : 'Vacant';

        return {
          state,
          district: dist,
          occupancyType,
          monopolyPartners,
          nonMonopolyPartners,
          monopolyBusiness,
          nonMonopolyBusiness,
          combinedBusiness,
          partnerCount: matchedAllocations.length,
        };
      });

      const monopolyCount = districts.filter((d) => d.occupancyType === 'Monopoly').length;
      const nonMonopolyCount = districts.filter((d) => d.occupancyType === 'Non-Monopoly').length;
      const vacantCount = districts.filter((d) => d.occupancyType === 'Vacant').length;

      const monopolyBusiness = districts.reduce((s, d) => s + d.monopolyBusiness, 0);
      const nonMonopolyBusiness = districts.reduce((s, d) => s + d.nonMonopolyBusiness, 0);
      const combinedBusiness = monopolyBusiness + nonMonopolyBusiness;
      const monopolySharePct =
        combinedBusiness > 0 ? Math.round((monopolyBusiness / combinedBusiness) * 1000) / 10 : 0;

      const nonMonopolyPartnerIds = new Set<string>();
      districts.forEach((d) => d.nonMonopolyPartners.forEach((p) => nonMonopolyPartnerIds.add(p.customerId)));

      return {
        state,
        isUT: UNION_TERRITORIES.has(state),
        totalDistricts: masterDistricts.length,
        monopolyCount,
        nonMonopolyCount,
        vacantCount,
        monopolyBusiness,
        nonMonopolyBusiness,
        combinedBusiness,
        monopolySharePct,
        nonMonopolyPartnerCount: nonMonopolyPartnerIds.size,
        districts,
      };
    });

  // Sort active revenue states highest-first, then monopoly count, then alphabetically
  rows.sort(
    (a, b) =>
      b.combinedBusiness - a.combinedBusiness ||
      b.monopolyCount - a.monopolyCount ||
      b.nonMonopolyCount - a.nonMonopolyCount ||
      a.state.localeCompare(b.state),
  );

  const nonMonopolyUniquePartners = new Set<string>();
  const vacantDistrictsList: TerritoryCommandSummary['vacantDistrictsList'] = [];

  for (const row of rows) {
    for (const d of row.districts) {
      d.nonMonopolyPartners.forEach((p) => nonMonopolyUniquePartners.add(p.customerId));
      if (d.occupancyType === 'Vacant') {
        vacantDistrictsList.push({
          state: row.state,
          district: d.district,
          isUT: row.isUT,
          nonMonopolyPartners: 0,
          nonMonopolyBusiness: 0,
        });
      }
    }
  }

  return {
    rows,
    totalDistricts: rows.reduce((s, r) => s + r.totalDistricts, 0),
    monopolyDistrictCount: rows.reduce((s, r) => s + r.monopolyCount, 0),
    nonMonopolyDistrictCount: rows.reduce((s, r) => s + r.nonMonopolyCount, 0),
    nonMonopolyPartnerCount: nonMonopolyUniquePartners.size,
    vacantDistrictCount: rows.reduce((s, r) => s + r.vacantCount, 0),
    monopolyBusinessTotal: rows.reduce((s, r) => s + r.monopolyBusiness, 0),
    nonMonopolyBusinessTotal: rows.reduce((s, r) => s + r.nonMonopolyBusiness, 0),
    combinedBusinessTotal: rows.reduce((s, r) => s + r.combinedBusiness, 0),
    vacantDistrictsList,
  };
}

export function exportVacantDistrictsMetaAdsCsv(summary: TerritoryCommandSummary, scopeLabel = 'india'): void {
  const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'State / UT',
    'Region Type',
    'Vacant District',
    'Meta Ads Geo-Target String',
    'Monopoly Status',
    'Campaign Objective',
  ];
  const rows = summary.vacantDistrictsList.map((item) => [
    escape(item.state),
    escape(item.isUT ? 'Union Territory' : 'State'),
    escape(item.district),
    escape(`${item.district}, ${item.state}, India`),
    escape('Vacant - Monopoly Available'),
    escape('PCD Pharma Franchise Lead Gen'),
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `madrosc_vacant_districts_meta_ads_${scopeLabel}_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
