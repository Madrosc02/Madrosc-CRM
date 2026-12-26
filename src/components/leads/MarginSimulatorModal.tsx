import React, { useMemo, useState } from 'react';
import { Calculator, MessageSquare, Sparkles, TrendingUp, X } from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import {
  type MarginSegmentMix,
  type MarginSchemeOption,
  simulateDistributorMargin,
} from '../../lib/leadsEngine';

interface MarginSimulatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  prospectFirm?: string;
  initialOrderValue?: number;
  onInsertIntoPitch: (summaryText: string) => void;
}

const ORDER_PRESETS = [50_000, 100_000, 250_000, 500_000] as const;

export const MarginSimulatorModal: React.FC<MarginSimulatorModalProps> = ({
  isOpen,
  onClose,
  prospectFirm,
  initialOrderValue = 100_000,
  onInsertIntoPitch,
}) => {
  const [orderValue, setOrderValue] = useState<number>(initialOrderValue || 100_000);
  const [segmentMix, setSegmentMix] = useState<MarginSegmentMix>('ortho_gastro_general');
  const [scheme, setScheme] = useState<MarginSchemeOption>('10+2');

  const sim = useMemo(
    () => simulateDistributorMargin({ orderValue, segmentMix, scheme }),
    [orderValue, segmentMix, scheme],
  );

  if (!isOpen) return null;

  const handleInsert = () => {
    const text = [
      `*💰 Monthly Distributor Profit Projection (${sim.segmentMixLabel}):*`,
      `• Opening Order (Rate): *${formatINR(sim.orderValue)}* | Scheme: *${sim.schemeLabel}*`,
      `• Stockist Trade Margin (${sim.stockistMarginPct}%): *${formatINR(sim.stockistTradeMargin)}*`,
      `• Free-Goods Scheme Bonus Value: *+${formatINR(sim.bonusGoodsValue)}*`,
      `• Est. Total Monthly Distributor Profit: *${formatINR(sim.totalDistributorProfit)} (${sim.effectiveRoiPct}% ROI)*`,
      `• Chemist / Retailer Margin (${sim.retailerMarginPct}% on MRP ${formatINR(sim.mrpRetailValue)}): *${formatINR(sim.retailerMarginAmount)}*`,
    ].join('\n');
    onInsertIntoPitch(text);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Calculator className="size-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-foreground">
                PCD Margin &amp; Distributor ROI Simulator
              </h2>
              <p className="text-xs text-muted-foreground">
                Live stockist + chemist profit breakdown{prospectFirm ? ` for ${prospectFirm}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Inputs */}
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Target Monthly Order Value (Rate)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {ORDER_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setOrderValue(preset)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold font-mono cursor-pointer transition-colors ${
                      orderValue === preset
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                    }`}
                  >
                    {formatINR(preset)}
                  </button>
                ))}
                <input
                  type="number"
                  min={10000}
                  step={5000}
                  value={orderValue}
                  onChange={(e) => setOrderValue(Number(e.target.value) || 0)}
                  className="w-36 rounded-lg border border-input bg-background px-3 py-1.5 font-mono text-xs font-bold text-foreground"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="mb-1 block font-bold uppercase tracking-wider text-muted-foreground">
                  Primary Segment Mix
                </label>
                <select
                  value={segmentMix}
                  onChange={(e) => setSegmentMix(e.target.value as MarginSegmentMix)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-semibold text-foreground"
                >
                  <option value="ortho_gastro_general">Ortho / Gastro / General (20% Stockist · 28.6% Chemist)</option>
                  <option value="cardio_derma_specialty">Cardiac-Diabetic / Derma (22% Stockist · 30% Chemist)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold uppercase tracking-wider text-muted-foreground">
                  Applicable Trade Scheme
                </label>
                <select
                  value={scheme}
                  onChange={(e) => setScheme(e.target.value as MarginSchemeOption)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-semibold text-foreground"
                >
                  <option value="10+1">10+1 (9.1% Bonus Stock)</option>
                  <option value="10+2">10+2 (16.7% Bonus Stock)</option>
                  <option value="20+3">20+3 (13.0% Bonus Stock)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Live Outputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Stockist Margin (Rate → Resale)
              </p>
              <p className="mt-1 text-lg font-bold font-mono text-foreground tabular-nums">
                {formatINR(sim.stockistTradeMargin)}
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                {sim.stockistMarginPct}% trade margin + {formatINR(sim.bonusGoodsValue)} free goods
              </p>
            </div>

            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Retailer Margin (Resale → MRP)
              </p>
              <p className="mt-1 text-lg font-bold font-mono text-foreground tabular-nums">
                {formatINR(sim.retailerMarginAmount)}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {sim.retailerMarginPct}% chemist margin on {formatINR(sim.mrpRetailValue)} MRP
              </p>
            </div>

            <div className="rounded-xl border border-emerald-400/50 bg-emerald-500/10 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                <TrendingUp className="size-3" />
                Est. Monthly Profit
              </p>
              <p className="mt-1 text-xl font-bold font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatINR(sim.totalDistributorProfit)}
              </p>
              <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200 tabular-nums">
                {sim.effectiveRoiPct}% Effective Monthly ROI
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-sky-300/60 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-200 flex items-center gap-2">
            <Sparkles className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
            <span>
              Total resale billing potential of <strong>{formatINR(sim.ptrSaleValue)}</strong> against{' '}
              <strong>{formatINR(sim.orderValue)}</strong> Rate investment ({sim.schemeLabel}).
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/30 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleInsert}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
          >
            <MessageSquare className="size-3.5" />
            Insert Profit Summary into WhatsApp Pitch
          </button>
        </div>
      </div>
    </div>
  );
};
