import type { Customer, Invoice, Payment, Sale } from '../types';
import { buildReconciledOrders, parseLocalDate } from './analyticsHubEngine';
import { extractPartnerMeta, getAvailableExecutives } from './partnerMetadata';
import { getExecutiveQuotas } from './workspace';

export interface FyMonthBucket {
  index: number; // 0 = Apr .. 11 = Mar
  monthIndex0: number; // JS calendar month 0..11
  year: number;
  shortLabel: string; // e.g. 'Apr'
  label: string; // e.g. 'Apr 26'
  key: string; // YYYY-MM
}

export interface PartyMonthlyCell {
  billed: number;
  collected: number;
}

export interface PartyMonthlyLedgerRow {
  customerId: string;
  customer: Customer;
  partnerName: string;
  state: string;
  district: string;
  territoryType: 'Monopoly' | 'Non-Monopoly';
  assignedExecutive: string;
  openingBalance: number;
  months: PartyMonthlyCell[]; // 12 entries: Apr .. Mar
  totalFyBilled: number;
  totalFyCollected: number;
  collectionEfficiencyPct: number;
  closingNetOutstanding: number;
}

export interface SalespersonMonthlyLedgerRow {
  executiveName: string;
  partnerCount: number;
  months: PartyMonthlyCell[]; // 12 entries: Apr .. Mar
  totalFyBilled: number;
  totalFyCollected: number;
  collectionRatioPct: number;
  fyTarget: number;
  targetAchievementPct: number;
  netOutstandingManaged: number;
}

const FY_MONTH_ORDER = [3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2] as const;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getCurrentIndianFyStartYear(now: Date = new Date()): number {
  const m = now.getMonth();
  const y = now.getFullYear();
  return m >= 3 ? y : y - 1;
}

export function buildFyMonths(fyStartYear: number): FyMonthBucket[] {
  return FY_MONTH_ORDER.map((monthIdx, idx) => {
    const year = monthIdx >= 3 ? fyStartYear : fyStartYear + 1;
    const yy = String(year).slice(-2);
    const shortLabel = MONTH_NAMES[monthIdx];
    return {
      index: idx,
      monthIndex0: monthIdx,
      year,
      shortLabel,
      label: `${shortLabel} '${yy}`,
      key: `${year}-${String(monthIdx + 1).padStart(2, '0')}`,
    };
  });
}

export function getAvailableFyStartYears(
  sales: Sale[],
  invoices: Invoice[],
  payments: Payment[],
  now: Date = new Date(),
): number[] {
  const curFy = getCurrentIndianFyStartYear(now);
  const years = new Set<number>([curFy, curFy - 1]);

  const registerDate = (iso?: string) => {
    const d = parseLocalDate(iso);
    if (Number.isNaN(d.getTime())) return;
    const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    if (fy >= 2020 && fy <= curFy + 1) years.add(fy);
  };

  sales.forEach((s) => registerDate(s.date));
  invoices.forEach((i) => registerDate(i.date));
  payments.forEach((p) => registerDate(p.date));

  return Array.from(years).sort((a, b) => b - a);
}

export function computePartyMonthlyLedger(params: {
  customers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  payments: Payment[];
  fyStartYear: number;
  now?: Date;
}): {
  months: FyMonthBucket[];
  rows: PartyMonthlyLedgerRow[];
} {
  const { customers, sales, invoices, payments, fyStartYear, now = new Date() } = params;
  const months = buildFyMonths(fyStartYear);
  const monthIdxByKey = new Map(months.map((m) => [m.key, m.index]));

  const fyStart = new Date(fyStartYear, 3, 1, 0, 0, 0, 0);
  const fyEnd = new Date(fyStartYear + 1, 2, 31, 23, 59, 59, 999);
  const curFy = getCurrentIndianFyStartYear(now);

  const reconciledOrders = buildReconciledOrders(sales, invoices);

  const ordersByCust = new Map<string, typeof reconciledOrders>();
  for (const ord of reconciledOrders) {
    const arr = ordersByCust.get(ord.customerId) || [];
    arr.push(ord);
    ordersByCust.set(ord.customerId, arr);
  }

  const paysByCust = new Map<string, Payment[]>();
  for (const pay of payments) {
    const arr = paysByCust.get(pay.customerId) || [];
    arr.push(pay);
    paysByCust.set(pay.customerId, arr);
  }

  const curMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const curMonthBucketIdx = monthIdxByKey.get(curMonthKey);

  const rows: PartyMonthlyLedgerRow[] = customers.map((customer) => {
    const meta = extractPartnerMeta(customer);
    const cells: PartyMonthlyCell[] = Array.from({ length: 12 }, () => ({ billed: 0, collected: 0 }));

    let preFyBilled = 0;
    let preFyCollected = 0;
    let postFyBilled = 0;
    let postFyCollected = 0;

    const custOrders = ordersByCust.get(customer.id) || [];
    for (const ord of custOrders) {
      if (ord.dateObj < fyStart) {
        preFyBilled += ord.amount;
      } else if (ord.dateObj > fyEnd) {
        postFyBilled += ord.amount;
      } else {
        const key = `${ord.dateObj.getFullYear()}-${String(ord.dateObj.getMonth() + 1).padStart(2, '0')}`;
        const idx = monthIdxByKey.get(key);
        if (idx !== undefined) cells[idx].billed += Math.round(ord.amount);
      }
    }

    // Reconcile current calendar month against authoritative salesThisMonth if missing in current FY
    if (fyStartYear === curFy && curMonthBucketIdx !== undefined) {
      const mtdVal = Math.round(Number(customer.salesThisMonth) || 0);
      if (cells[curMonthBucketIdx].billed === 0 && mtdVal > 0) {
        cells[curMonthBucketIdx].billed = mtdVal;
      }
    }

    const custPayments = paysByCust.get(customer.id) || [];
    for (const pay of custPayments) {
      const amt = Math.round(Number(pay.amount) || 0);
      if (amt <= 0) continue;
      const d = parseLocalDate(pay.date);
      if (Number.isNaN(d.getTime())) continue;
      if (d < fyStart) {
        preFyCollected += amt;
      } else if (d > fyEnd) {
        postFyCollected += amt;
      } else {
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const idx = monthIdxByKey.get(key);
        if (idx !== undefined) cells[idx].collected += amt;
      }
    }

    const totalFyBilled = cells.reduce((s, c) => s + c.billed, 0);
    const totalFyCollected = cells.reduce((s, c) => s + c.collected, 0);

    const liveOutstanding = Math.max(0, Math.round(Number(customer.outstandingBalance) || 0));
    const ledgerPreFyNet = Math.max(0, Math.round(preFyBilled - preFyCollected));

    let openingBalance = ledgerPreFyNet;
    let closingNetOutstanding = Math.max(0, openingBalance + totalFyBilled - totalFyCollected);

    if (fyStartYear === curFy) {
      // Back-reconcile Opening Balance from authoritative current Net Outstanding when historical pre-FY rows are incomplete
      closingNetOutstanding = liveOutstanding;
      openingBalance = Math.max(
        0,
        closingNetOutstanding + postFyBilled - postFyCollected + totalFyCollected - totalFyBilled,
      );
    }

    const collectiblePool = openingBalance + totalFyBilled;
    const collectionEfficiencyPct =
      collectiblePool > 0
        ? Math.min(100, Math.round((totalFyCollected / collectiblePool) * 1000) / 10)
        : totalFyCollected > 0
          ? 100
          : 0;

    return {
      customerId: customer.id,
      customer,
      partnerName: customer.firmName || customer.name,
      state: customer.state || 'Unknown',
      district: customer.district || '',
      territoryType: meta.monopolyStatus,
      assignedExecutive: meta.owner || 'Unassigned',
      openingBalance,
      months: cells,
      totalFyBilled,
      totalFyCollected,
      collectionEfficiencyPct,
      closingNetOutstanding,
    };
  });

  rows.sort(
    (a, b) =>
      b.totalFyBilled - a.totalFyBilled ||
      b.closingNetOutstanding - a.closingNetOutstanding ||
      a.partnerName.localeCompare(b.partnerName),
  );

  return { months, rows };
}

export function computeSalespersonMonthlyLedger(params: {
  customers: Customer[];
  partyRows: PartyMonthlyLedgerRow[];
  fyStartYear: number;
  monthlyTarget?: number;
  now?: Date;
}): SalespersonMonthlyLedgerRow[] {
  const { customers, partyRows, fyStartYear, monthlyTarget = 4000000, now = new Date() } = params;
  const knownExecs = getAvailableExecutives(customers);
  const execQuotas = getExecutiveQuotas();
  const curFy = getCurrentIndianFyStartYear(now);

  // Months elapsed in current FY (Apr = 1 .. Mar = 12) for fair target attainment calculation
  const monthsInScope =
    fyStartYear === curFy
      ? (now.getMonth() >= 3 ? now.getMonth() - 3 + 1 : now.getMonth() + 9 + 1)
      : 12;

  const grouped = new Map<string, PartyMonthlyLedgerRow[]>();
  knownExecs.forEach((exec) => grouped.set(exec, []));

  for (const row of partyRows) {
    const key = row.assignedExecutive || 'Unassigned';
    const arr = grouped.get(key) || [];
    arr.push(row);
    grouped.set(key, arr);
  }

  const totalAssignedPartners = Math.max(1, partyRows.length);
  const execList: SalespersonMonthlyLedgerRow[] = [];

  for (const [executiveName, rows] of grouped.entries()) {
    if (rows.length === 0 && executiveName === 'Unassigned') continue;

    const months: PartyMonthlyCell[] = Array.from({ length: 12 }, (_, mIdx) => ({
      billed: rows.reduce((s, r) => s + r.months[mIdx].billed, 0),
      collected: rows.reduce((s, r) => s + r.months[mIdx].collected, 0),
    }));

    const totalFyBilled = rows.reduce((s, r) => s + r.totalFyBilled, 0);
    const totalFyCollected = rows.reduce((s, r) => s + r.totalFyCollected, 0);
    const netOutstandingManaged = rows.reduce((s, r) => s + r.closingNetOutstanding, 0);

    const collectionRatioPct =
      totalFyBilled > 0
        ? Math.min(200, Math.round((totalFyCollected / totalFyBilled) * 1000) / 10)
        : totalFyCollected > 0
          ? 100
          : 0;

    const configuredMonthlyQuota =
      execQuotas[executiveName] ||
      Math.round((monthlyTarget * Math.max(1, rows.length)) / totalAssignedPartners);
    const fyTarget = configuredMonthlyQuota * Math.max(1, monthsInScope);

    const targetAchievementPct =
      fyTarget > 0 ? Math.round((totalFyBilled / fyTarget) * 1000) / 10 : 0;

    execList.push({
      executiveName,
      partnerCount: rows.length,
      months,
      totalFyBilled,
      totalFyCollected,
      collectionRatioPct,
      fyTarget,
      targetAchievementPct,
      netOutstandingManaged,
    });
  }

  execList.sort(
    (a, b) =>
      b.totalFyBilled - a.totalFyBilled ||
      b.totalFyCollected - a.totalFyCollected ||
      a.executiveName.localeCompare(b.executiveName),
  );

  return execList;
}
