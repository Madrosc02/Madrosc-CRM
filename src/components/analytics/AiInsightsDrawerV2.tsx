import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, RefreshCw, Sparkles, X } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { useToast } from '../../contexts/ToastContext';
import { formatLakhs } from '../../lib/currencyFormat';
import { buildLocalCeoDiagnosticBrief } from '../../lib/analyticsV2Helpers';
import MarkdownRenderer from '../ui/MarkdownRenderer';

export interface AnalyticsBriefContext {
  scopeLabel: string;
  dateRangeLabel: string;
  periodRevenue: number;
  activationPct: number;
  activeCount: number;
  totalCount: number;
  dsoDays: number | null;
  paretoTop5Pct: number;
  overdueAmount: number;
  topOpportunities: { name: string; avg3m: number }[];
}

interface AiInsightsDrawerV2Props {
  open: boolean;
  context: AnalyticsBriefContext;
  onClose: () => void;
}

/**
 * Fixed right-side slide-over drawer (0px layout height impact).
 * Trade-Secret Firewall: sends ONLY aggregated non-sensitive workspace metrics.
 */
export const AiInsightsDrawerV2: React.FC<AiInsightsDrawerV2Props> = ({
  open,
  context,
  onClose,
}) => {
  const { addToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [markdown, setMarkdown] = useState('');
  const [source, setSource] = useState<'ai' | 'local'>('ai');

  const generateBrief = async () => {
    setLoading(true);
    const localFallback = buildLocalCeoDiagnosticBrief({
      scopeLabel: context.scopeLabel,
      periodRevenue: context.periodRevenue,
      activationPct: context.activationPct,
      activeCount: context.activeCount,
      totalCount: context.totalCount,
      dsoDays: context.dsoDays,
      paretoTop5Pct: context.paretoTop5Pct,
      overdueAmount: context.overdueAmount,
      topOpportunities: context.topOpportunities,
    });

    if (!isSupabaseConfigured) {
      setSource('local');
      setMarkdown(localFallback);
      setLoading(false);
      return;
    }

    try {
      const promptText = [
        `Generate a concise 4-bullet CEO Diagnostic Brief in markdown for Madrosc Pharma's Partner CRM Analytics Hub.`,
        `Scope: ${context.scopeLabel} | Window: ${context.dateRangeLabel}`,
        `Metrics (NO vendor/cost data):`,
        `- Period Billed Revenue: ${formatLakhs(context.periodRevenue)}`,
        `- Partner Activation: ${context.activeCount}/${context.totalCount} (${context.activationPct.toFixed(1)}%)`,
        `- DSO: ${context.dsoDays !== null ? `${context.dsoDays} days` : 'N/A'}`,
        `- Overdue (>30d): ${formatLakhs(context.overdueAmount)}`,
        `- Top-5 Pareto Concentration: ${context.paretoTop5Pct}%`,
        `- Top Dormant Opportunities: ${context.topOpportunities.slice(0, 5).map((o) => `${o.name} (${formatLakhs(o.avg3m)}/mo)`).join(', ') || 'None'}`,
        `Keep it sharp, factual, executive-ready (4 short bullets max, no invented figures).`,
      ].join('\n');

      const { data, error } = await supabase.functions.invoke('ai-remark-parser', {
        body: {
          action: 'crm_chat',
          message: promptText,
          workspace: 'partner_crm',
          contextSnapshot: {
            page: 'Analytics Hub',
            scope: context.scopeLabel,
          },
        },
      });

      const reply = data?.reply || data?.text || data?.message;
      if (error || !reply || typeof reply !== 'string') {
        setSource('local');
        setMarkdown(localFallback);
      } else {
        setSource('ai');
        setMarkdown(reply);
      }
    } catch {
      setSource('local');
      setMarkdown(localFallback);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && !markdown && !loading) {
      void generateBrief();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[95] flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-label="CEO Diagnostic AI Insights"
        className="relative z-10 flex h-full w-full max-w-[420px] flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl"
      >
        <div className="shrink-0 flex items-center justify-between gap-2 bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] px-4 py-3.5 text-white">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="size-4 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold leading-tight truncate">CEO Diagnostic Brief</h2>
              <p className="text-[10.5px] text-blue-100/90 truncate">
                {context.scopeLabel} · {source === 'ai' ? 'Gemini 2.5 Flash' : 'Deterministic Summary'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void generateBrief()}
              title="Regenerate brief"
              className="rounded-md bg-white/10 hover:bg-white/20 p-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Insights"
              className="rounded-md bg-white/10 hover:bg-white/20 p-1.5 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 text-xs leading-relaxed text-slate-800 dark:text-slate-100 space-y-3">
          {loading ? (
            <div className="py-12 text-center text-slate-500 animate-pulse">
              Synthesizing filtered revenue, activation &amp; working capital signals...
            </div>
          ) : (
            <MarkdownRenderer content={markdown} />
          )}
        </div>

        <div className="shrink-0 flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5 text-[11px]">
          <span className="text-slate-500 dark:text-slate-400">
            Zero vendor/cost data shared
          </span>
          <button
            type="button"
            disabled={!markdown}
            onClick={() => {
              navigator.clipboard?.writeText(markdown).catch(() => {});
              addToast('CEO Diagnostic Brief copied!', 'success');
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-semibold text-foreground hover:bg-muted cursor-pointer disabled:opacity-50"
          >
            <Copy className="size-3" />
            Copy
          </button>
        </div>
      </aside>
    </div>,
    document.body,
  );
};
