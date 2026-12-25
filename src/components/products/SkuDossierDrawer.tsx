import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Calculator,
  CheckCircle2,
  Lock,
  MapPin,
  PackageCheck,
  Pencil,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../ui/sheet';
import type { Customer, Invoice, Payment, Product } from '../../types';
import type { ProductMetrics } from '../../utils/productAnalytics';
import { formatINR } from '../../lib/currencyFormat';
import { buildPartnerCallContext } from '../../lib/analyticsHubEngine';
import {
  getPcdUnitEconomics,
  getTherapeuticComboPairing,
  savePcdProductOverride,
  simulateDealDeskScheme,
} from '../../lib/pcdUnitEconomics';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';

interface SkuDossierDrawerProps {
  product: Product | null;
  metrics: ProductMetrics | null;
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  products: Product[];
  showAdminCost?: boolean;
  onClose: () => void;
  onEdit: (product: Product) => void;
}

type SkuTab = 'buying' | 'whitespace' | 'regional' | 'batch-margin';
type SimPreset = 'Net Rate' | '10+1' | '10+2' | '5+1' | 'Custom';

export const SkuDossierDrawer: React.FC<SkuDossierDrawerProps> = ({
  product,
  metrics,
  customers,
  invoices,
  payments,
  products,
  showAdminCost = false,
  onClose,
  onEdit,
}) => {
  const navigate = useNavigate();
  const { user, enterpriseRole } = useAuth();
  const isSuperAdmin =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    enterpriseRole === 'super_admin';
  const canViewAdminCost = isSuperAdmin && showAdminCost;
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState<SkuTab>('buying');

  // Deal-Desk Live Scheme Simulator State
  const [simPreset, setSimPreset] = useState<SimPreset>('10+1');
  const [customDiscountPct, setCustomDiscountPct] = useState<number>(12);

  // Therapeutic Combo Partner selector
  const [comboTargetCustomerId, setComboTargetCustomerId] = useState<string>('');

  const buyersSet = useMemo(
    () => new Set((metrics?.buyers || []).map(b => b.customerId)),
    [metrics],
  );

  const whiteSpacePartners = useMemo(() => {
    return customers
      .filter(c => c.tier !== 'Dead' && !buyersSet.has(c.id))
      .sort((a, b) => (Number(b.avg6MoSales) || 0) - (Number(a.avg6MoSales) || 0));
  }, [customers, buyersSet]);

  const totalPartnersCount = customers.length;

  const comboPairing = useMemo(
    () => (product ? getTherapeuticComboPairing(product, products) : null),
    [product, products],
  );

  const comboPairedEcon = useMemo(
    () => (comboPairing ? getPcdUnitEconomics(comboPairing.pairedProduct) : null),
    [comboPairing],
  );

  const defaultComboPartner = useMemo(
    () =>
      whiteSpacePartners[0] ||
      customers.find(c => c.tier !== 'Dead') ||
      customers[0] ||
      null,
    [whiteSpacePartners, customers],
  );

  useEffect(() => {
    if (!product || !metrics) return;
    const lbl = metrics.economics.schemeLabel;
    if (lbl === 'Net Rate' || lbl === '10+1' || lbl === '10+2' || lbl === '5+1') {
      setSimPreset(lbl);
    } else {
      setSimPreset('Custom');
      setCustomDiscountPct(metrics.economics.schemeDilutionPct || 10);
    }
    setComboTargetCustomerId(defaultComboPartner?.id || '');
  }, [product?.id, metrics?.economics.schemeLabel, defaultComboPartner?.id]);

  const simResult = useMemo(() => {
    if (!metrics) return null;
    return simulateDealDeskScheme({
      netPcdRate: metrics.economics.netPcdRate,
      landingCost: metrics.economics.landingCost,
      schemePreset: simPreset,
      customDiscountPct,
    });
  }, [metrics, simPreset, customDiscountPct]);

  const handlePitchInCallMode = (partner: Customer, queuedProducts?: Product[]) => {
    const ctx = buildPartnerCallContext({
      customer: partner,
      invoices,
      payments,
      products,
      source: product ? `SKU Pitch: ${product.brandName}` : 'SKU Dossier',
    });
    const skus = (queuedProducts && queuedProducts.length > 0 ? queuedProducts : product ? [product] : [])
      .map(p => p.id)
      .filter(Boolean);
    const url = skus.length > 0 ? `${ctx.callModeUrl}&pitchSkus=${encodeURIComponent(skus.join(','))}` : ctx.callModeUrl;
    onClose();
    navigate(url);
  };

  const handleApplySimulatedScheme = () => {
    if (!product || !simResult) return;
    if (simResult.guardrailTier === 'floor-locked') {
      addToast('Floor Locked: Cannot apply schemes yielding below 20% net margin.', 'error');
      return;
    }
    savePcdProductOverride(product.id, { schemeLabel: simResult.schemeLabel });
    window.dispatchEvent(new Event('pcd-product-overrides-updated'));
    addToast(`Applied ${simResult.schemeLabel} (${simResult.netMarginPercent.toFixed(1)}% margin) to ${product.brandName}.`, 'success');
  };

  if (!product || !metrics) {
    return (
      <Sheet open={false} onOpenChange={() => onClose()}>
        <SheetContent side="right" className="w-full sm:max-w-[700px]" />
      </Sheet>
    );
  }

  const econ = metrics.economics;
  const totalRegionalRev = metrics.stateBreakdown.reduce((s, r) => s + r.revenue, 0);
  const selectedComboPartner =
    customers.find(c => c.id === comboTargetCustomerId) || defaultComboPartner;

  const TABS: { id: SkuTab; label: string }[] = [
    { id: 'buying', label: `Buying Partners (${metrics.buyers.length})` },
    { id: 'whitespace', label: `Cross-Sell White-Space (${whiteSpacePartners.length})` },
    { id: 'regional', label: 'State & Regional Demand' },
    { id: 'batch-margin', label: canViewAdminCost ? 'Batch (FEFO), Procurement & Margin' : 'Batch (FEFO) & Pricing' },
  ];

  return (
    <Sheet open={Boolean(product)} onOpenChange={open => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[720px] p-0 flex flex-col h-full bg-white dark:bg-[#0e1525] border-l border-slate-200 dark:border-slate-800"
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
                {canViewAdminCost && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/50 tabular-nums">
                    {econ.netMarginPercent.toFixed(1)}% Net Margin
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50">
                  {econ.schemeLabel}
                </span>
                {econ.needsReorderIndent && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/50">
                    90-Day Indent Alert
                  </span>
                )}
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
              <p className="text-[10px] uppercase font-semibold text-slate-400">Rate / MRP</p>
              <p className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {formatINR(econ.netPcdRate)} / {formatINR(econ.mrp)}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
              <p className="text-[10px] uppercase font-semibold text-slate-400">Revenue (Qty×Net)</p>
              <p className="text-xs font-bold font-mono text-blue-600 dark:text-blue-400 tabular-nums mt-0.5">
                {formatINR(metrics.totalRevenue)}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
              <p className="text-[10px] uppercase font-semibold text-slate-400">Stock / ROP</p>
              <p className={`text-xs font-bold font-mono tabular-nums mt-0.5 ${econ.needsReorderIndent ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
                {econ.availableBoxes} / {econ.reorderPointBoxes}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
              <p className="text-[10px] uppercase font-semibold text-slate-400">Penetration</p>
              <p className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {metrics.buyers.length} / {totalPartnersCount} Partners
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

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* TAB 1: BUYING PARTNERS */}
          {activeTab === 'buying' && (
            <div className="space-y-4">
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
                        <th className="py-2.5 px-3 text-right">Volume</th>
                        <th className="py-2.5 px-3 text-right">Revenue (Qty×Rate)</th>
                        {canViewAdminCost && <th className="py-2.5 px-3 text-right">Margin</th>}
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
                          {canViewAdminCost && (
                            <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                              {b.averageMargin.toFixed(1)}%
                            </td>
                          )}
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

          {/* TAB 2: CROSS-SELL WHITE-SPACE & THERAPEUTIC COMBO BASKET */}
          {activeTab === 'whitespace' && (
            <div className="space-y-4">
              {/* Therapeutic Combo / Frequently Pitched Together Pairing Card */}
              {comboPairing && comboPairedEcon && (
                <div className="p-4 rounded-xl border border-indigo-200/90 dark:border-indigo-800/60 bg-gradient-to-br from-indigo-50/90 via-white to-white dark:from-indigo-950/35 dark:via-[#141e33] dark:to-[#0e1525] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                        <Sparkles className="w-3.5 h-3.5" />
                        Therapeutic Combo / Frequently Pitched Together
                      </span>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        {comboPairing.rationale}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800">
                      <p className="text-[10px] uppercase font-bold text-slate-400">Primary SKU</p>
                      <p className="font-bold text-slate-900 dark:text-white mt-0.5">{product.brandName}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{product.composition}</p>
                      <p className="font-mono font-semibold text-blue-600 dark:text-blue-400 mt-1">
                        Net: {formatINR(econ.netPcdRate)} · {econ.schemeLabel}
                      </p>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white dark:bg-[#0e1525] border border-indigo-200/80 dark:border-indigo-800/50">
                      <p className="text-[10px] uppercase font-bold text-indigo-600 dark:text-indigo-400">
                        Combo Companion SKU
                      </p>
                      <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                        {comboPairing.pairedProduct.brandName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {comboPairing.pairedProduct.composition}
                      </p>
                      <p className="font-mono font-semibold text-indigo-700 dark:text-indigo-300 mt-1">
                        Net: {formatINR(comboPairedEcon.netPcdRate)} · {comboPairedEcon.schemeLabel}
                      </p>
                    </div>
                  </div>

                  {selectedComboPartner && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        aria-label="Select partner for combo Call Mode pitch"
                        value={comboTargetCustomerId}
                        onChange={e => setComboTargetCustomerId(e.target.value)}
                        className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0e1525] text-xs font-medium text-slate-800 dark:text-slate-100"
                      >
                        {customers
                          .filter(c => c.tier !== 'Dead')
                          .map(c => (
                            <option key={c.id} value={c.id}>
                              {c.firmName} ({c.district}, {c.state})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          handlePitchInCallMode(selectedComboPartner, [
                            product,
                            comboPairing.pairedProduct,
                          ])
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer shadow-xs shrink-0"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        Pitch Combo in Call Mode
                      </button>
                    </div>
                  )}
                </div>
              )}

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
                        onClick={() => handlePitchInCallMode(partner, [product])}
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

          {/* TAB 4: MULTI-BATCH FEFO, PROCUREMENT & DEAL-DESK SCHEME SIMULATOR */}
          {activeTab === 'batch-margin' && (
            <div className="space-y-5">
              {/* 90-Day Procurement & Reorder Engine Summary */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33]/65 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <PackageCheck className="w-3.5 h-3.5 text-emerald-500" />
                    90-Day Procurement &amp; Reorder Engine
                  </h4>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      econ.artworkStatus === 'Market Ready'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
                        : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50'
                    }`}
                  >
                    Artwork: {econ.artworkStatus}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  {canViewAdminCost && (
                    <div className="p-2.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800 col-span-2">
                      <p className="text-[10px] uppercase text-slate-400 font-semibold">Contract Manufacturer / Vendor</p>
                      <p className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">{econ.vendorName}</p>
                    </div>
                  )}
                  <div className="p-2.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
                    <p className="text-[10px] uppercase text-slate-400 font-semibold">Batch MOQ</p>
                    <p className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                      {econ.batchMoq} boxes
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
                    <p className="text-[10px] uppercase text-slate-400 font-semibold">Lead Time / Safety</p>
                    <p className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                      {econ.leadTimeDays}d + {econ.safetyStockDays}d
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs">
                  <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                    Reorder Point: <strong className="font-mono text-slate-900 dark:text-white">{econ.reorderPointBoxes} boxes</strong>{' '}
                    <span className="text-[11px] text-slate-400">
                      ({econ.dailyVelocity}/d × {econ.leadTimeDays}d + {econ.safetyStockBoxes} safety)
                    </span>
                  </span>
                  {econ.needsReorderIndent ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 text-[11px] font-bold tabular-nums">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Reorder Alert · Indent {econ.indent90DayQty} boxes (90d)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[11px] font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Stock Healthy Above Reorder Point
                    </span>
                  )}
                </div>
              </div>

              {/* Multi-Batch FEFO Inventory Table */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Boxes className="w-3.5 h-3.5 text-amber-500" />
                    Multi-Batch FEFO (First-Expiry, First-Out) Inventory
                  </h4>
                  <span className="text-[11px] text-slate-400">Sorted earliest expiry first</span>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-[#141e33] text-slate-500 dark:text-slate-400 uppercase text-[10px] font-bold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">FEFO</th>
                        <th className="py-2.5 px-3">Batch Number</th>
                        <th className="py-2.5 px-3">Mfg Date</th>
                        <th className="py-2.5 px-3">Expiry Date</th>
                        <th className="py-2.5 px-3 min-w-[115px]">Remaining Shelf-Life</th>
                        <th className="py-2.5 px-3 text-right">Boxes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {econ.batches.map((b, idx) => {
                        const nearExp = b.daysToExpiry < 180;
                        const lifeColor =
                          b.remainingShelfLifePct < 25
                            ? 'bg-rose-500'
                            : b.remainingShelfLifePct < 50
                              ? 'bg-amber-500'
                              : 'bg-emerald-500';
                        return (
                          <tr key={b.batchNo}>
                            <td className="py-2.5 px-3">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  idx === 0
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                #{idx + 1} {idx === 0 ? 'Pick' : ''}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                              {b.batchNo}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-500 dark:text-slate-400">
                              {b.mfgDate}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-200">
                              {b.expiryDate}
                              <span className={`block text-[10px] ${nearExp ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-400'}`}>
                                {b.daysToExpiry}d left
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${lifeColor}`}
                                    style={{ width: `${b.remainingShelfLifePct}%` }}
                                  />
                                </div>
                                <span className="font-mono font-bold text-[11px] tabular-nums text-slate-800 dark:text-slate-200">
                                  {b.remainingShelfLifePct}%
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {b.boxesAvailable.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Interactive Live Deal-Desk Scheme & Margin Guardrail Simulator (Super Admin + Cost View ON) */}
              {canViewAdminCost && simResult && (
                <div className="p-4 rounded-xl border border-blue-200/80 dark:border-blue-800/60 bg-blue-50/40 dark:bg-[#141e33]/80 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300 flex items-center gap-1.5">
                      <Calculator className="w-4 h-4" />
                      Live Scheme &amp; Margin Guardrail Simulator
                    </h4>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        simResult.guardrailTier === 'rep-approved'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
                          : simResult.guardrailTier === 'manager-approval'
                            ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700'
                            : 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700'
                      }`}
                    >
                      {simResult.guardrailTier === 'rep-approved' && <ShieldCheck className="w-3.5 h-3.5" />}
                      {simResult.guardrailTier === 'manager-approval' && <ShieldAlert className="w-3.5 h-3.5" />}
                      {simResult.guardrailTier === 'floor-locked' && <Lock className="w-3.5 h-3.5" />}
                      {simResult.guardrailLabel}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['Net Rate', '10+1', '10+2', '5+1', 'Custom'] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSimPreset(preset)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          simPreset === preset
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-[#0e1525] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {preset === 'Custom' ? 'Custom % Off' : preset}
                      </button>
                    ))}
                    {simPreset === 'Custom' && (
                      <div className="flex items-center gap-1.5 ml-1">
                        <input
                          type="number"
                          min={0}
                          max={70}
                          step={0.5}
                          value={customDiscountPct}
                          onChange={(e) => setCustomDiscountPct(Math.max(0, Math.min(70, Number(e.target.value) || 0)))}
                          className="w-20 px-2.5 py-1.5 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-[#0e1525] font-mono text-xs font-bold text-slate-900 dark:text-white"
                        />
                        <span className="text-xs font-semibold text-slate-500">%</span>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
                      <p className="text-[10px] uppercase text-slate-400 font-semibold">Effective Net Rate</p>
                      <p className="font-mono font-bold text-blue-700 dark:text-blue-300 mt-0.5 tabular-nums">
                        {formatINR(simResult.effectiveNetRate)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
                      <p className="text-[10px] uppercase text-slate-400 font-semibold">Net Margin ₹ / Box</p>
                      <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {formatINR(simResult.netMarginAmount)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800">
                      <p className="text-[10px] uppercase text-slate-400 font-semibold">Simulated Margin %</p>
                      <p
                        className={`font-mono font-extrabold mt-0.5 tabular-nums ${
                          simResult.guardrailTier === 'rep-approved'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : simResult.guardrailTier === 'manager-approval'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {simResult.netMarginPercent.toFixed(1)}%
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Landing COGS: {formatINR(econ.landingCost)} · Base Net Rate: {formatINR(econ.netPcdRate)}
                    </span>
                    <button
                      type="button"
                      onClick={handleApplySimulatedScheme}
                      disabled={simResult.guardrailTier === 'floor-locked'}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-rose-400/50 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                    >
                      {simResult.guardrailTier === 'floor-locked' ? 'Floor Locked (<20%)' : 'Apply Scheme to SKU'}
                    </button>
                  </div>
                </div>
              )}

              {/* Full Rate Summary (Admin Cost Waterfall only when Super Admin enables Cost View) */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33]/60 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-emerald-500" />
                  {canViewAdminCost ? 'Admin Unit Economics Waterfall (MRP → Rate → Cost)' : 'Pricing Summary (Rate & MRP)'}
                </h4>

                <div className="space-y-2 text-xs">
                  {(canViewAdminCost
                    ? [
                        { label: 'MRP (Max Retail Price incl. GST)', value: formatINR(econ.mrp), tone: 'text-slate-900 dark:text-white' },
                        { label: `Franchise Billing Rate (GST ${econ.gstPercentage}% [${econ.cgstRate}% CGST + ${econ.sgstRate}% SGST])`, value: formatINR(econ.netPcdRate), tone: 'text-blue-700 dark:text-blue-400 font-bold' },
                        { label: `Trade Scheme Dilution (${econ.schemeLabel})`, value: `-${econ.schemeDilutionPct.toFixed(1)}%`, tone: 'text-amber-700 dark:text-amber-400' },
                        { label: 'Effective Net Realization / Box', value: formatINR(econ.effectiveNetRealization), tone: 'text-indigo-700 dark:text-indigo-300 font-bold' },
                        { label: 'Landing Cost / Manufacturing COGS', value: `-${formatINR(econ.landingCost)}`, tone: 'text-rose-600 dark:text-rose-400' },
                      ]
                    : [
                        { label: 'Franchise Billing Rate', value: formatINR(econ.netPcdRate), tone: 'text-blue-700 dark:text-blue-400 font-bold' },
                        { label: 'MRP (Max Retail Price incl. GST)', value: formatINR(econ.mrp), tone: 'text-slate-900 dark:text-white' },
                        { label: 'Active Trade Scheme', value: econ.schemeLabel, tone: 'text-amber-700 dark:text-amber-400 font-semibold' },
                        { label: `HSN & GST`, value: `${product.hsnCode || '30049099'} · ${econ.gstPercentage}% GST`, tone: 'text-slate-700 dark:text-slate-200' },
                      ]
                  ).map(step => (
                    <div
                      key={step.label}
                      className="flex items-center justify-between py-1.5 border-b border-slate-200/60 dark:border-slate-800 last:border-b-0"
                    >
                      <span className="text-slate-600 dark:text-slate-300">{step.label}</span>
                      <span className={`font-mono tabular-nums ${step.tone}`}>{step.value}</span>
                    </div>
                  ))}
                  {canViewAdminCost && (
                    <div className="flex items-center justify-between pt-2 border-t-2 border-emerald-500/40">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Net PCD Margin / Box
                      </span>
                      <span className="font-mono font-extrabold text-sm text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatINR(econ.netMarginAmount)} ({econ.netMarginPercent.toFixed(1)}%)
                      </span>
                    </div>
                  )}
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
