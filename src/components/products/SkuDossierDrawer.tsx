import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../ui/sheet';
import type { Customer, Invoice, Payment, Product } from '../../types';
import type { ProductMetrics } from '../../utils/productAnalytics';
import { formatINR } from '../../lib/currencyFormat';
import { buildPartnerCallContext } from '../../lib/analyticsHubEngine';

interface SkuDossierDrawerProps {
  product: Product | null;
  metrics: ProductMetrics | null;
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  products: Product[];
  onClose: () => void;
  onEdit: (product: Product) => void;
}

type SkuTab = 'buying' | 'whitespace' | 'regional' | 'batch-margin';

export const SkuDossierDrawer: React.FC<SkuDossierDrawerProps> = ({
  product,
  metrics,
  customers,
  invoices,
  payments,
  products,
  onClose,
  onEdit,
}) => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<SkuTab>('buying');

  const buyersSet = useMemo(
    () => new Set((metrics?.buyers || []).map(b => b.customerId)),
    [metrics],
  );

  const whiteSpacePartners = useMemo(() => {
    return customers
      .filter(c => c.tier !== 'Dead' && !buyersSet.has(c.id))
      .sort((a, b) => (Number(b.avg6MoSales) || 0) - (Number(a.avg6MoSales) || 0));
  }, [customers, buyersSet]);

  const activePartnersCount = useMemo(
    () => customers.filter(c => c.tier !== 'Dead').length,
    [customers],
  );

  const handlePitchInCallMode = (partner: Customer) => {
    const ctx = buildPartnerCallContext({
      customer: partner,
      invoices,
      payments,
      products,
      source: product ? `SKU Pitch: ${product.brandName}` : 'SKU Dossier',
    });
    onClose();
    navigate(ctx.callModeUrl);
  };

  if (!product || !metrics) {
    return (
      <Sheet open={false} onOpenChange={() => onClose()}>
        <SheetContent side="right" className="w-full sm:max-w-[680px]" />
      </Sheet>
    );
  }

  const econ = metrics.economics;
  const totalRegionalRev = metrics.stateBreakdown.reduce((s, r) => s + r.revenue, 0);

  const TABS: { id: SkuTab; label: string }[] = [
    { id: 'buying', label: `Buying Partners (${metrics.buyers.length})` },
    { id: 'whitespace', label: `Cross-Sell White-Space (${whiteSpacePartners.length})` },
    { id: 'regional', label: 'State & Regional Demand' },
    { id: 'batch-margin', label: 'Batch, Expiry & Margin' },
  ];

  return (
    <Sheet open={Boolean(product)} onOpenChange={open => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[700px] p-0 flex flex-col h-full bg-white dark:bg-[#0e1525] border-l border-slate-200 dark:border-slate-800"
      >
        <SheetHeader className="p-5 pb-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#141e33]/75">
          <div className="flex items-start justify-between gap-3 pr-8">
            <SheetTitle className="text-left min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {product.brandName}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/50">
                  {product.segment || 'General'}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/50 tabular-nums">
                  {econ.netMarginPercent.toFixed(1)}% Net Margin
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50">
                  {econ.schemeLabel}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-normal mt-1">
                {product.composition} · {product.packing} ({econ.dosageForm}) · HSN {product.hsnCode || '30049099'} ({econ.gstPercentage}% GST)
              </p>
            </SheetTitle>

            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(product);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shrink-0 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit SKU
            </button>
          </div>

          {/* Summary Mini Strip */}
          <div className="grid grid-cols-4 gap-2 mt-3">
            <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
              <p className="text-[10px] uppercase font-semibold text-slate-400">MRP / Net PCD</p>
              <p className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {formatINR(econ.mrp)} / {formatINR(econ.netPcdRate)}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
              <p className="text-[10px] uppercase font-semibold text-slate-400">Revenue</p>
              <p className="text-xs font-bold font-mono text-blue-600 dark:text-blue-400 tabular-nums mt-0.5">
                {formatINR(metrics.totalRevenue)}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
              <p className="text-[10px] uppercase font-semibold text-slate-400">Stock &amp; Cover</p>
              <p className={`text-xs font-bold font-mono tabular-nums mt-0.5 ${econ.isLowStock ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
                {econ.availableBoxes} box · {econ.daysOfCover}d
              </p>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
              <p className="text-[10px] uppercase font-semibold text-slate-400">Penetration</p>
              <p className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {metrics.buyers.length} / {activePartnersCount}
              </p>
            </div>
          </div>

          {/* 4 Dossier Tabs */}
          <div className="flex gap-1.5 mt-3 overflow-x-auto pb-0.5">
            {TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-semibold text-xs transition-all whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* TAB 1: BUYING PARTNERS */}
          {activeTab === 'buying' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-blue-500" />
                  Active Partners Ordering {product.brandName}
                </h4>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                  {metrics.totalSoldQty.toLocaleString('en-IN')} total boxes
                </span>
              </div>

              {metrics.buyers.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  No franchise partners have ordered this SKU in the selected period yet.
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-[#141e33] text-slate-500 dark:text-slate-400 uppercase text-[10px] font-bold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Partner</th>
                        <th className="py-2.5 px-3 text-right">Monthly / Total Vol</th>
                        <th className="py-2.5 px-3 text-right">Revenue</th>
                        <th className="py-2.5 px-3 text-right">Margin</th>
                        <th className="py-2.5 px-3 text-right">Last Order</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {metrics.buyers.map(b => (
                        <tr key={b.customerId} className="hover:bg-slate-50/70 dark:hover:bg-[#141e33]/50">
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{b.customerName}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {b.district}, {b.state}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {b.quantity.toLocaleString('en-IN')} boxes
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatINR(b.revenue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {b.averageMargin.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400 tabular-nums">
                            {new Date(b.lastPurchaseDate).toLocaleDateString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CROSS-SELL WHITE-SPACE */}
          {activeTab === 'whitespace' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    Cross-Sell White-Space Partners (0 Units Bought)
                  </h4>
                  <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                    Active franchise partners not yet ordering {product.brandName}. Launch Call Mode to pitch {econ.schemeLabel} scheme.
                  </p>
                </div>
              </div>

              {whiteSpacePartners.length === 0 ? (
                <div className="p-8 text-center text-xs text-emerald-600 dark:text-emerald-400 border border-dashed border-emerald-200 dark:border-emerald-900/50 rounded-xl">
                  100% penetration — every active franchise partner has ordered this SKU!
                </div>
              ) : (
                <div className="space-y-2">
                  {whiteSpacePartners.map(partner => (
                    <div
                      key={partner.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#141e33]/60 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {partner.firmName}
                          </p>
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {partner.tier}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {partner.district}, {partner.state} · 6-Mo Avg: {formatINR(partner.avg6MoSales || 0)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handlePitchInCallMode(partner)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        Pitch in Call Mode
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: STATE & REGIONAL DEMAND */}
          {activeTab === 'regional' && (
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                State-Wise Dispatch Breakdown
              </h4>

              {metrics.stateBreakdown.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  No state-level dispatch recorded for this SKU in the selected period.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {metrics.stateBreakdown.map(st => {
                    const sharePct =
                      totalRegionalRev > 0 ? Math.round((st.revenue / totalRegionalRev) * 1000) / 10 : 0;
                    return (
                      <div
                        key={st.state}
                        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#141e33]/60 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div>
                            <span className="font-bold text-slate-900 dark:text-slate-100">{st.state}</span>
                            <span className="text-slate-500 dark:text-slate-400 ml-2">
                              · {st.partnerCount} partner{st.partnerCount === 1 ? '' : 's'} · {st.quantity.toLocaleString('en-IN')} boxes
                            </span>
                          </div>
                          <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatINR(st.revenue)} ({sharePct}%)
                          </div>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${Math.min(100, sharePct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: BATCH, EXPIRY & MARGIN WATERFALL */}
          {activeTab === 'batch-margin' && (
            <div className="space-y-5">
              {/* Marg ERP Batch & Expiry Table */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Boxes className="w-3.5 h-3.5 text-amber-500" />
                  Marg ERP Batch &amp; Expiry Inventory
                </h4>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-[#141e33] text-slate-500 dark:text-slate-400 uppercase text-[10px] font-bold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Batch #</th>
                        <th className="py-2.5 px-3">Mfg Date</th>
                        <th className="py-2.5 px-3">Expiry Date</th>
                        <th className="py-2.5 px-3 text-right">Boxes</th>
                        <th className="py-2.5 px-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {econ.batches.map(b => {
                        const nearExp = b.daysToExpiry < 180;
                        return (
                          <tr key={b.batchNo}>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                              {b.batchNo}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-500 dark:text-slate-400">
                              {b.mfgDate}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-200">
                              {b.expiryDate} ({b.daysToExpiry}d)
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {b.boxesAvailable.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {nearExp ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/50">
                                  <AlertTriangle className="w-3 h-3" />
                                  Near Expiry (&lt;6m)
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50">
                                  <ShieldCheck className="w-3 h-3" />
                                  Healthy
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Full Rate Ladder Waterfall */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33]/60 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-emerald-500" />
                  PCD Unit Economics Waterfall (MRP → PTR → PTS → Landing Cost)
                </h4>

                <div className="space-y-2 text-xs">
                  {[
                    { label: 'MRP (Max Retail Price incl. GST)', value: formatINR(econ.mrp), tone: 'text-slate-900 dark:text-white' },
                    { label: `PTR (Price to Retailer · Excl. ${econ.gstPercentage}% GST [${econ.cgstRate}% CGST + ${econ.sgstRate}% SGST])`, value: formatINR(econ.ptr), tone: 'text-slate-700 dark:text-slate-200' },
                    { label: 'PTS (Price to Stockist · -10% margin)', value: formatINR(econ.pts), tone: 'text-slate-700 dark:text-slate-200' },
                    { label: 'Net PCD Franchise Billing Rate', value: formatINR(econ.netPcdRate), tone: 'text-blue-700 dark:text-blue-400 font-bold' },
                    { label: `Trade Scheme Dilution (${econ.schemeLabel})`, value: `-${econ.schemeDilutionPct.toFixed(1)}%`, tone: 'text-amber-700 dark:text-amber-400' },
                    { label: 'Effective Net Realization / Box', value: formatINR(econ.effectiveNetRealization), tone: 'text-indigo-700 dark:text-indigo-300 font-bold' },
                    { label: 'Landing Cost / Manufacturing COGS', value: `-${formatINR(econ.landingCost)}`, tone: 'text-rose-600 dark:text-rose-400' },
                  ].map(step => (
                    <div
                      key={step.label}
                      className="flex items-center justify-between py-1.5 border-b border-slate-200/60 dark:border-slate-800 last:border-b-0"
                    >
                      <span className="text-slate-600 dark:text-slate-300">{step.label}</span>
                      <span className={`font-mono tabular-nums ${step.tone}`}>{step.value}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-2 border-t-2 border-emerald-500/40">
                    <span className="font-bold text-slate-900 dark:text-white">
                      Net PCD Margin / Box
                    </span>
                    <span className="font-mono font-extrabold text-sm text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatINR(econ.netMarginAmount)} ({econ.netMarginPercent.toFixed(1)}%)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default SkuDossierDrawer;
