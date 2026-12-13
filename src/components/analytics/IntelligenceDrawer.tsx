import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  Layers,
  MapPin,
  Package,
  Phone,
  ReceiptText,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useApp } from '../../contexts/AppContext';
import {
  buildPartnerCallContext,
  computeGranularPartnerAging,
  normalizeTherapeuticDivision,
  parseLocalDate,
} from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import type { Invoice, InvoiceItem } from '../../types';
import type { IntelligenceDrilldownTarget } from './AnalyticsDrilldownContext';

interface IntelligenceDrawerProps {
  target: IntelligenceDrilldownTarget | null;
  onClose: () => void;
  onSelectTarget: (next: IntelligenceDrilldownTarget) => void;
}

const IntelligenceDrawer: React.FC<IntelligenceDrawerProps> = ({
  target,
  onClose,
  onSelectTarget,
}) => {
  const navigate = useNavigate();
  const { invoices, allPayments, products } = useApp();

  const scopedCustomers = useMemo(() => {
    if (!target) return [];
    if (target.kind === 'partner') return [target.customer];
    if (target.kind === 'executive') return target.executive.assignedCustomers;
    return target.customers;
  }, [target]);

  const scopedIds = useMemo(
    () => new Set(scopedCustomers.map((c) => c.id)),
    [scopedCustomers],
  );

  const custById = useMemo(() => {
    const map = new Map<string, (typeof scopedCustomers)[number]>();
    scopedCustomers.forEach((c) => map.set(c.id, c));
    return map;
  }, [scopedCustomers]);

  const productByBrand = useMemo(() => {
    const map = new Map<string, (typeof products)[number]>();
    products.forEach((p) => {
      if (p.brandName) map.set(p.brandName.trim().toLowerCase(), p);
    });
    return map;
  }, [products]);

  const underlyingInvoices = useMemo<Invoice[]>(() => {
    if (!target) return [];
    return invoices
      .filter((inv) => scopedIds.has(inv.customerId))
      .sort((a, b) => parseLocalDate(b.date).getTime() - parseLocalDate(a.date).getTime())
      .slice(0, 20);
  }, [target, invoices, scopedIds]);

  const agingSummary = useMemo(() => {
    const rows = computeGranularPartnerAging({
      customers: scopedCustomers,
      invoices,
      payments: allPayments,
    });
    return {
      rows,
      b0_15: rows.reduce((s, r) => s + r.bucket0_15, 0),
      b16_30: rows.reduce((s, r) => s + r.bucket16_30, 0),
      b31_60: rows.reduce((s, r) => s + r.bucket31_60, 0),
      b60Plus: rows.reduce((s, r) => s + r.bucket60Plus, 0),
      total: rows.reduce((s, r) => s + r.totalOutstanding, 0),
    };
  }, [scopedCustomers, invoices, allPayments]);

  const skuMix = useMemo(() => {
    const skuTotals = new Map<string, { name: string; division: string; qty: number; amount: number }>();
    for (const inv of invoices) {
      if (!scopedIds.has(inv.customerId)) continue;
      for (const item of inv.items || []) {
        const name = (item.productName || '').trim();
        if (!name) continue;
        const prod = productByBrand.get(name.toLowerCase());
        const division = normalizeTherapeuticDivision(prod?.segment) || prod?.segment || 'General';
        const prev = skuTotals.get(name) || { name, division, qty: 0, amount: 0 };
        prev.qty += Number(item.quantity) || 0;
        prev.amount += Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
        skuTotals.set(name, prev);
      }
    }
    return Array.from(skuTotals.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);
  }, [invoices, scopedIds, productByBrand]);

  const primaryCallPartner = useMemo(() => {
    if (!target) return null;
    if (target.kind === 'partner') return target.customer;
    if (scopedCustomers.length === 0) return null;
    // Pick highest overdue or top revenue partner for instant Call Mode bridge
    const sorted = [...scopedCustomers].sort(
      (a, b) =>
        (b.outstandingBalance || 0) - (a.outstandingBalance || 0) ||
        (b.salesThisMonth || 0) - (a.salesThisMonth || 0),
    );
    return sorted[0];
  }, [target, scopedCustomers]);

  const primaryCallContext = useMemo(() => {
    if (!primaryCallPartner) return null;
    return buildPartnerCallContext({
      customer: primaryCallPartner,
      invoices,
      payments: allPayments,
      products,
      source: 'Intelligence Drawer',
    });
  }, [primaryCallPartner, invoices, allPayments, products]);

  const headerInfo = useMemo(() => {
    if (!target) {
      return { title: '', subtitle: '', icon: Users };
    }
    if (target.kind === 'partner') {
      return {
        title: target.customer.firmName || target.customer.name,
        subtitle: `${target.customer.district || '—'}, ${target.customer.state || 'India'} · ${target.customer.tier} · ${target.customer.monopolyStatus}`,
        icon: Users,
      };
    }
    if (target.kind === 'state') {
      return {
        title: `${target.stateName} Territory Dossier`,
        subtitle: `${scopedCustomers.length} franchise partner${scopedCustomers.length === 1 ? '' : 's'} · Reconciled invoices, aging & SKU mix`,
        icon: MapPin,
      };
    }
    if (target.kind === 'executive') {
      return {
        title: `${target.executive.name} — ${target.executive.role}`,
        subtitle: `${target.executive.territoryDesk} · ${target.executive.totalAccounts} assigned partners · ${target.executive.quotaPct}% quota attainment`,
        icon: UserCheck,
      };
    }
    return {
      title: `${target.title} — Intelligence Breakdown`,
      subtitle: `${scopedCustomers.length} matching partner${scopedCustomers.length === 1 ? '' : 's'} · Underlying ledger & invoices`,
      icon: Layers,
    };
  }, [target, scopedCustomers.length]);

  const HeaderIcon = headerInfo.icon;
  const totalSalesMtd = scopedCustomers.reduce((s, c) => s + (Number(c.salesThisMonth) || 0), 0);

  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl bg-white dark:bg-[#0e1525] border-l border-slate-200 dark:border-slate-800 p-0 flex flex-col gap-0"
      >
        {/* Header + Primary Call Mode CTA */}
        <SheetHeader className="p-5 pr-12 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#141e33]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <span className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200/80 dark:bg-blue-950/50 dark:border-blue-800/50 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                <HeaderIcon className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <SheetTitle className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {headerInfo.title}
                </SheetTitle>
                <SheetDescription className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {headerInfo.subtitle}
                </SheetDescription>
              </div>
            </div>
          </div>

          {primaryCallContext && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200/80 bg-blue-50/70 dark:border-blue-800/40 dark:bg-blue-950/30 px-3 py-2">
              <div className="min-w-0 flex-1 text-[11px] text-blue-900 dark:text-blue-200">
                <span className="font-bold">Call Brief ({primaryCallContext.customerName}):</span>{' '}
                <span>{primaryCallContext.bannerText}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate(primaryCallContext.callModeUrl);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0 shadow-xs"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Open in Call Mode</span>
              </button>
            </div>
          )}
        </SheetHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Summary Strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33] p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                MTD Sales
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {formatLakhs(totalSalesMtd)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33] p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Open Ledger
              </div>
              <div className="text-base font-bold text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums">
                {formatLakhs(agingSummary.total)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33] p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Invoices Logged
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {underlyingInvoices.length}
              </div>
            </div>
          </div>

          {/* Overdue Ledger Aging */}
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141e33] p-4">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <ReceiptText className="w-3.5 h-3.5 text-rose-500" />
                Overdue Ledger Aging
              </h4>
              <span className="text-xs font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                Total: {formatINR(agingSummary.total)}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-lg bg-slate-50 dark:bg-[#1b2845] p-2 border border-slate-200/60 dark:border-slate-700/60">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">0–15d</div>
                <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100 mt-0.5 tabular-nums">
                  {formatINR(agingSummary.b0_15)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-[#1b2845] p-2 border border-slate-200/60 dark:border-slate-700/60">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">16–30d</div>
                <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100 mt-0.5 tabular-nums">
                  {formatINR(agingSummary.b16_30)}
                </div>
              </div>
              <div className="rounded-lg bg-amber-50/70 dark:bg-amber-950/30 p-2 border border-amber-200/70 dark:border-amber-800/40">
                <div className="text-[10px] text-amber-800 dark:text-amber-300">31–60d</div>
                <div className="text-xs font-mono font-bold text-amber-800 dark:text-amber-200 mt-0.5 tabular-nums">
                  {formatINR(agingSummary.b31_60)}
                </div>
              </div>
              <div className="rounded-lg bg-rose-50/70 dark:bg-rose-950/30 p-2 border border-rose-200/70 dark:border-rose-800/40">
                <div className="text-[10px] text-rose-700 dark:text-rose-300">60+ Overdue</div>
                <div className="text-xs font-mono font-bold text-rose-700 dark:text-rose-200 mt-0.5 tabular-nums">
                  {formatINR(agingSummary.b60Plus)}
                </div>
              </div>
            </div>
          </div>

          {/* SKU Mix */}
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141e33] p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-3">
              <Package className="w-3.5 h-3.5 text-blue-500" />
              SKU &amp; Therapeutic Mix
            </h4>
            {skuMix.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No invoiced SKU line items recorded in this slice yet.</p>
            ) : (
              <div className="space-y-2">
                {skuMix.map((sku) => (
                  <div
                    key={sku.name}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-50/70 dark:bg-[#1b2845] px-3 py-2 border border-slate-200/60 dark:border-slate-700/50 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 block truncate">
                        {sku.name}
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        {sku.division} · {sku.qty.toLocaleString('en-IN')} units
                      </span>
                    </div>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100 shrink-0 tabular-nums">
                      {formatINR(sku.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Underlying Invoices */}
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141e33] p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-3">
              <FileText className="w-3.5 h-3.5 text-emerald-500" />
              Underlying Invoices ({underlyingInvoices.length})
            </h4>
            {underlyingInvoices.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No uploaded invoices found for this selection.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {underlyingInvoices.map((inv) => {
                  const cust = custById.get(inv.customerId);
                  return (
                    <div
                      key={inv.id}
                      className="rounded-lg border border-slate-200/70 dark:border-slate-700/50 bg-slate-50/60 dark:bg-[#1b2845] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {inv.invoiceNo}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 ml-2">
                            {inv.date.slice(0, 10)}
                          </span>
                          {cust && target?.kind !== 'partner' && (
                            <span className="block text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                              {cust.firmName || cust.name}
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 shrink-0 tabular-nums">
                          {formatINR(inv.totalAmount)}
                        </span>
                      </div>
                      {inv.items && inv.items.length > 0 && (
                        <div className="mt-1.5 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {inv.items.map((it: InvoiceItem) => `${it.productName} (${it.quantity})`).join(' · ')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Partner Breakdown (for KPI, State, Executive targets) */}
          {target?.kind !== 'partner' && (
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141e33] p-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-3">
                <Users className="w-3.5 h-3.5 text-indigo-500" />
                Franchise Partners ({scopedCustomers.length})
              </h4>
              {scopedCustomers.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No partners match this slice.</p>
              ) : (
                <div className="space-y-2">
                  {[...scopedCustomers]
                    .sort((a, b) => (b.salesThisMonth || 0) - (a.salesThisMonth || 0))
                    .map((c) => {
                      const ctx = buildPartnerCallContext({
                        customer: c,
                        invoices,
                        payments: allPayments,
                        products,
                        source: 'Intelligence Drawer',
                      });
                      return (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/70 dark:border-slate-700/50 bg-slate-50/60 dark:bg-[#1b2845] p-2.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectTarget({ kind: 'partner', customer: c })}
                            className="min-w-0 flex-1 text-left cursor-pointer group"
                          >
                            <span className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 block truncate">
                              {c.firmName || c.name}
                            </span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                              {c.district}, {c.state} · MTD {formatINR(c.salesThisMonth || 0)} · Bal {formatINR(c.outstandingBalance || 0)}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              navigate(ctx.callModeUrl);
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            <Phone className="w-3 h-3" />
                            Call
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default IntelligenceDrawer;
