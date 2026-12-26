import React, { useMemo, useState } from 'react';
import { Check, Copy, Lock, ShieldCheck, Sparkles, Stethoscope } from 'lucide-react';
import type { Customer, Invoice, Product } from '../../types';
import { formatINR } from '../../lib/currencyFormat';
import {
  computePartnerCrossSellRecommendations,
  type CrossSellPitchRecommendation,
} from '../../lib/portfolioWeaponsEngine';
import { useToast } from '../../contexts/ToastContext';

interface SmartCrossSellPitchPanelProps {
  customer: Customer;
  customerInvoices: Invoice[];
  products: Product[];
  /**
   * SECURITY / VISIBILITY GUARD:
   * Confidential Per-Client Trial Scheme recommendations (e.g. 10+2 Intro Trial Offer)
   * MUST ONLY render inside Call Mode (readOnly={false}) and never in Client Dossier or public sheets.
   */
  readOnly?: boolean;
  onLogPitchRemark?: (rec: CrossSellPitchRecommendation) => Promise<void> | void;
}

export const SmartCrossSellPitchPanel: React.FC<SmartCrossSellPitchPanelProps> = ({
  customer,
  customerInvoices,
  products,
  readOnly = false,
  onLogPitchRemark,
}) => {
  const { addToast } = useToast();
  const [copiedSkuId, setCopiedSkuId] = useState<string | null>(null);

  const recommendations = useMemo(
    () =>
      computePartnerCrossSellRecommendations({
        customer,
        customerInvoices,
        products,
      }).slice(0, 6),
    [customer, customerInvoices, products],
  );

  const handleCopyPitch = (rec: CrossSellPitchRecommendation) => {
    const snippet = [
      `Hi ${customer.personName || customer.firmName},`,
      `Sharing ${rec.product.brandName} (${rec.product.composition}) for your ${rec.segment} basket:`,
      `• Uses: ${rec.clinicalUses.slice(0, 2).join('; ')}`,
      `• Pack: ${rec.product.packing} | Rate: ${formatINR(rec.ptr)} | Net Rate: ${formatINR(rec.netRate)}`,
      ...(!readOnly
        ? [`• Opening Trial Allocation: ${rec.confidentialTrialScheme}`]
        : []),
    ].join('\n');
    navigator.clipboard.writeText(snippet);
    setCopiedSkuId(rec.product.id);
    addToast(`Copied pitch for ${rec.product.brandName}`, 'success');
    setTimeout(() => setCopiedSkuId((prev) => (prev === rec.product.id ? null : prev)), 1800);
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1525] shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#141e33] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              Smart Cross-Sell &amp; Gap Pitch
              <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                {recommendations.length} Priority SKUs
              </span>
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Segment-aware white-space gaps in {customer.firmName}&rsquo;s active lines + Seasonal/New Launches
            </p>
          </div>
        </div>

        {!readOnly ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
            <Lock className="w-3 h-3" /> Call-Mode Only Trial Slabs Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
            Read-Only Summary (Open Call Mode for Trial Slabs)
          </span>
        )}
      </div>

      {recommendations.length === 0 ? (
        <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
          All active portfolio SKUs are already billed by {customer.firmName}.
        </div>
      ) : (
        <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3">
          {recommendations.map((rec) => (
            <div
              key={rec.product.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33]/70 p-3 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {rec.product.brandName}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                        {rec.segment}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                      {rec.product.composition} · {rec.product.packing}
                    </p>
                  </div>

                  <div className="text-right shrink-0 font-mono text-[11px]">
                    <p className="font-bold text-slate-900 dark:text-white">{formatINR(rec.netRate)}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Rate {formatINR(rec.ptr)}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      rec.isSameSegmentSister
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                        : rec.isSeasonalOrNewLaunch
                          ? 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800'
                          : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {rec.priorityReason}
                  </span>
                </div>

                {/* Clinical Uses */}
                <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/80 dark:border-slate-800 text-[11px]">
                  <p className="font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 mb-0.5">
                    <Stethoscope className="w-3 h-3 text-indigo-500" /> Clinical Pitch Uses
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-400">
                    {rec.clinicalUses.slice(0, 2).map((u, i) => (
                      <li key={i}>{u}</li>
                    ))}
                  </ul>
                </div>

                {/* CONFIDENTIAL TRIAL SCHEME: CALL MODE ONLY */}
                {!readOnly && (
                  <div className="p-2.5 rounded-lg bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-800/70 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-amber-900 dark:text-amber-300 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Confidential Client Trial Offer
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white font-mono text-[10px] font-bold">
                        {rec.confidentialTrialScheme}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 dark:text-amber-200/90 leading-snug">
                      {rec.trialPitchScript}
                    </p>
                  </div>
                )}
              </div>

              {!readOnly && (
                <div className="flex items-center gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleCopyPitch(rec)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0e1525] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    {copiedSkuId === rec.product.id ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copiedSkuId === rec.product.id ? 'Copied' : 'Copy Pitch'}
                  </button>
                  {onLogPitchRemark && (
                    <button
                      type="button"
                      onClick={() => onLogPitchRemark(rec)}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Log Trial Pitch
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SmartCrossSellPitchPanel;
