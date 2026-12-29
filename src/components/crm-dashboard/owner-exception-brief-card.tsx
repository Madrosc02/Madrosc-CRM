import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Flame,
  PackageX,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { formatINR } from '../../lib/currencyFormat';
import {
  buildLocalOwnerExceptionDigest,
  type NearExpiryBatchBuyerMatch,
  type SeatWarmerLeadLike,
} from '../../lib/workingCapitalEngine';
import { fetchNearExpiryBuyerMatchesFromDb } from '../../services/workingCapitalApi';
import type { Customer, Invoice, PaymentCommitment, Product } from '../../types';

interface OwnerExceptionBriefCardProps {
  isOwnerSuperAdmin: boolean;
  isDemoMode: boolean;
  customers: Customer[];
  invoices: Invoice[];
  products: Product[];
  leads: SeatWarmerLeadLike[];
  paymentCommitments: PaymentCommitment[];
  onOpenRedReceivables?: () => void;
}

export const OwnerExceptionBriefCard: React.FC<OwnerExceptionBriefCardProps> = ({
  isOwnerSuperAdmin,
  isDemoMode,
  customers,
  invoices,
  products,
  leads,
  paymentCommitments,
  onOpenRedReceivables,
}) => {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(true);
  const [nearExpiryMatches, setNearExpiryMatches] = useState<NearExpiryBatchBuyerMatch[]>([]);
  const [aiBriefText, setAiBriefText] = useState<string | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);

  useEffect(() => {
    if (!isOwnerSuperAdmin) return;
    let active = true;
    void fetchNearExpiryBuyerMatchesFromDb(12, isDemoMode).then((rows) => {
      if (active) setNearExpiryMatches(rows);
    });
    return () => {
      active = false;
    };
  }, [isOwnerSuperAdmin, isDemoMode]);

  const digest = useMemo(
    () =>
      buildLocalOwnerExceptionDigest({
        customers,
        invoices,
        products,
        leads,
        paymentCommitments,
        nearExpiryMatches,
      }),
    [customers, invoices, products, leads, paymentCommitments, nearExpiryMatches],
  );

  if (!isOwnerSuperAdmin) return null;

  const handleGenerateCooBrief = async () => {
    if (loadingAi || !isSupabaseConfigured) return;
    setLoadingAi(true);
    try {
      const prompt = [
        'Write a crisp 4-bullet executive morning exception memo (English + crisp Hinglish clarity allowed, NO cost prices or manufacturer names) for Madrosc Pharma owner based on these exact figures:',
        `- Broken/overdue payment promises: ${digest.brokenPromisesCount} totaling ${formatINR(digest.brokenPromisesValue)}`,
        `- Receivables aged >60 days: ${digest.overdueRedCount} partners totaling ${formatINR(digest.overdueRedValue)}`,
        `- SKUs inside 65-day manufacturing runway or <=50 boxes: ${digest.lowRunwaySkusCount} SKUs`,
        `- Near-expiry (<9m) stock batches: ${digest.nearExpiryBatchesCount} batches (${digest.nearExpiryQty} units)`,
        `- Underperforming Monopoly Seat-Warmers with waiting leads: ${digest.seatWarmerWithLeadsCount} districts (${digest.seatWarmersTotalCount} total low-yield)`,
        'Be concrete and direct — one prioritized action per bullet.',
      ].join('\n');

      const { data, error } = await supabase.functions.invoke('ai-remark-parser', {
        body: { action: 'gemini_generate', prompt, workspace: 'partner_crm' },
      });
      if (error) throw error;
      const text = String(data?.text || data?.output || data?.summary || '').trim();
      setAiBriefText(
        text ||
          `1. Collect ${formatINR(digest.brokenPromisesValue)} from ${digest.brokenPromisesCount} broken promises & prioritize ${digest.overdueRedCount} >60d accounts.\n2. Trigger repeat POs for ${digest.lowRunwaySkusCount} <65d runway SKUs.\n3. Push ${digest.nearExpiryBatchesCount} short-expiry batches in Call Mode.\n4. Review ${digest.seatWarmerWithLeadsCount} monopoly territories with waiting leads.`,
      );
    } catch {
      setAiBriefText(
        `1. Collect ${formatINR(digest.brokenPromisesValue)} across ${digest.brokenPromisesCount} overdue payment promises (${digest.overdueRedCount} partners >60d).\n2. Review ${digest.lowRunwaySkusCount} <65d runway SKUs in Purchase Reorder Queue.\n3. Liquidate ${digest.nearExpiryBatchesCount} batches (<9m expiry) via top buyers.\n4. Audit ${digest.seatWarmerWithLeadsCount} low-yield monopolies blocking waiting leads.`,
      );
    } finally {
      setLoadingAi(false);
    }
  };

  return (
    <section
      aria-label="Owner Exception Digest"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex size-6 items-center justify-center rounded-md bg-[#0F1E3D] text-amber-300">
            <ShieldAlert className="size-3.5" />
          </span>
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
              Owner Exception Digest · Working Capital &amp; Territory Radar
            </h3>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
              Super Admin live summary · zero-action noise suppressed
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loadingAi}
            onClick={() => void handleGenerateCooBrief()}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0F6B54] hover:bg-[#0D5B47] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="size-3" />
            {loadingAi ? 'Drafting Memo...' : 'AI COO Brief'}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-3.5 space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => (onOpenRedReceivables ? onOpenRedReceivables() : navigate('/clients'))}
              className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/60 dark:bg-rose-950/25 p-2.5 text-left hover:border-rose-400 cursor-pointer transition-colors"
            >
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">
                <span>Broken Promises / &gt;60d</span>
                <ArrowUpRight className="size-3" />
              </div>
              <p className="mt-1 font-mono text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {digest.brokenPromisesCount} · {formatINR(digest.overdueRedValue)}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {digest.overdueRedCount} accounts &gt;60d overdue
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate('/purchase')}
              className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/25 p-2.5 text-left hover:border-amber-400 cursor-pointer transition-colors"
            >
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                <span>&le;65d Stock Runway SKUs</span>
                <PackageX className="size-3" />
              </div>
              <p className="mt-1 font-mono text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {digest.lowRunwaySkusCount} SKUs
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Inside WHO-GMP reorder window
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate('/call-mode')}
              className="rounded-xl border border-orange-200 dark:border-orange-800/70 bg-orange-50/60 dark:bg-orange-950/25 p-2.5 text-left hover:border-orange-400 cursor-pointer transition-colors"
            >
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-orange-800 dark:text-orange-300">
                <span>Near-Expiry (&lt;9m) Cash Risk</span>
                <Flame className="size-3" />
              </div>
              <p className="mt-1 font-mono text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {digest.nearExpiryBatchesCount} Batches
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {digest.nearExpiryQty.toLocaleString('en-IN')} units matched to buyers
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate('/leads/territory')}
              className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/60 dark:bg-indigo-950/25 p-2.5 text-left hover:border-indigo-400 cursor-pointer transition-colors"
            >
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-indigo-800 dark:text-indigo-300">
                <span>Seat-Warmers w/ Waiting Leads</span>
                <Users className="size-3" />
              </div>
              <p className="mt-1 font-mono text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {digest.seatWarmerWithLeadsCount} Districts
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {digest.seatWarmersTotalCount} total low-yield monopolies
              </p>
            </button>
          </div>

          {aiBriefText && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/25 px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-100 whitespace-pre-line">
              <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 mb-1">
                <AlertTriangle className="size-3" /> Executive COO Briefing
              </div>
              {aiBriefText}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
